import type { HostelRegistryRepository } from '@worker/modules/hostels/registry.repository';
import { computeHostelOnboardingStatus } from '@worker/modules/hostels/onboarding';
import { generateOpaqueToken } from '@worker/security/session';
import type { DomainVerificationStatus } from '@worker/types/context';
import { AppError } from '@worker/types/errors';

export interface DnsTxtLookupAdapter {
  lookupTxtRecords(fqdn: string): Promise<readonly string[]>;
}

export interface DomainVerificationChallenge {
  readonly hostelId: string;
  readonly hostname: string;
  readonly verificationStatus: DomainVerificationStatus;
  readonly txtRecordName: string;
  readonly txtRecordValue: string;
  readonly verifiedAt: string | null;
}

const TXT_PREFIX = 'hm-domain-verify=';

function stripQuotedTxtSegments(raw: string): string {
  // DNS DoH responses wrap TXT strings in quotes, sometimes split across segments ("a" "b").
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .split(/"\s+"/)
      .map((part) => part.replace(/^"+|"+$/g, ''))
      .join('');
  }
  return trimmed;
}

export const defaultCloudflareDohTxtAdapter: DnsTxtLookupAdapter = {
  async lookupTxtRecords(fqdn: string): Promise<readonly string[]> {
    const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(fqdn)}&type=TXT`;
    const res = await fetch(url, {
      headers: { Accept: 'application/dns-json' },
    });
    if (!res.ok) {
      throw new AppError(
        'DNS_LOOKUP_FAILED',
        `DNS TXT lookup failed (HTTP ${res.status}).`,
        503
      );
    }

    const payload = (await res.json()) as {
      Status?: number;
      Answer?: Array<{ type?: number; data?: string }>;
    };

    if (!Array.isArray(payload.Answer)) {
      return [];
    }

    return payload.Answer.filter((ans) => ans.type === 16 && typeof ans.data === 'string').map(
      (ans) => stripQuotedTxtSegments(ans.data!)
    );
  },
};

/**
 * Cryptographic DNS TXT ownership verification for custom hostel domains.
 * Never marks a domain VERIFIED merely because an A/CNAME record resolves.
 */
export class DomainVerificationService {
  constructor(
    private readonly hostelRepo: HostelRegistryRepository,
    private readonly dnsAdapter: DnsTxtLookupAdapter = defaultCloudflareDohTxtAdapter
  ) {}

  async getVerificationChallenge(
    hostelId: string
  ): Promise<DomainVerificationChallenge> {
    const hostel = await this.hostelRepo.findHostelById(hostelId);
    if (!hostel) {
      throw new AppError('NOT_FOUND', 'Hostel not found in registry.', 404);
    }
    if (!hostel.primaryDomain) {
      throw new AppError(
        'DOMAIN_NOT_CONFIGURED',
        'Configure a primary custom domain before requesting ownership verification.',
        409
      );
    }

    let token = hostel.primaryDomain.verificationToken;
    if (!token) {
      token = generateOpaqueToken(24);
      await this.hostelRepo.updateHostel({
        hostelId: hostel.hostelId,
        now: new Date(),
        domainVerificationPatch: {
          domainId: hostel.primaryDomain.domainId,
          verificationToken: token,
        },
      });
    }

    return {
      hostelId: hostel.hostelId,
      hostname: hostel.primaryDomain.hostname,
      verificationStatus: hostel.primaryDomain.verificationStatus,
      txtRecordName: `_hm-verify.${hostel.primaryDomain.hostname}`,
      txtRecordValue: `${TXT_PREFIX}${token}`,
      verifiedAt: hostel.primaryDomain.verifiedAt?.toISOString() ?? null,
    };
  }

  async verifyDomainOwnership(input: {
    actorUserId: string;
    hostelId: string;
    requestId?: string | null;
    sourceIp?: string | null;
  }): Promise<{
    verified: boolean;
    message: string;
    challenge: DomainVerificationChallenge;
  }> {
    const challenge = await this.getVerificationChallenge(input.hostelId);
    const hostel = (await this.hostelRepo.findHostelById(input.hostelId))!;
    const domain = hostel.primaryDomain!;

    const txtValues = await this.dnsAdapter.lookupTxtRecords(
      challenge.txtRecordName
    );
    const matched = txtValues.some(
      (value) => value.trim() === challenge.txtRecordValue
    );

    const now = new Date();

    if (!matched) {
      const nextStatus: DomainVerificationStatus =
        txtValues.length > 0 ? 'FAILED' : 'PENDING';
      await this.hostelRepo.updateHostel({
        hostelId: hostel.hostelId,
        now,
        domainVerificationPatch: {
          domainId: domain.domainId,
          verificationStatus: nextStatus,
          verifiedAt: null,
        },
      });

      await this.hostelRepo.recordAuditEvent({
        actorPlatformUserId: input.actorUserId,
        hostelId: hostel.hostelId,
        action: 'HOSTEL_DOMAIN_VERIFICATION_FAILED',
        targetEntity: 'hostel_domains',
        targetEntityId: domain.domainId,
        requestId: input.requestId ?? null,
        sourceIp: input.sourceIp ?? null,
        metadata: {
          hostname: domain.hostname,
          txtRecordName: challenge.txtRecordName,
          txtRecordCount: txtValues.length,
        },
      });

      return {
        verified: false,
        message:
          txtValues.length === 0
            ? `No TXT record found at ${challenge.txtRecordName}. Add the verification TXT record and retry.`
            : `TXT record found at ${challenge.txtRecordName}, but token did not match expected value.`,
        challenge: {
          ...challenge,
          verificationStatus: nextStatus,
          verifiedAt: null,
        },
      };
    }

    const nextOnboardingStatus = computeHostelOnboardingStatus({
      hostelStatus: hostel.hostelStatus,
      database: hostel.database
        ? {
            configStatus: hostel.database.configStatus,
            healthStatus: hostel.database.healthStatus,
            schemaCompatibility: hostel.database.schemaCompatibility,
          }
        : null,
      domain: {
        hostname: domain.hostname,
        domainStatus: domain.domainStatus,
        verificationStatus: 'VERIFIED',
        sslStatus: domain.sslStatus,
      },
      initialAdminCreated: hostel.initialAdminCreated,
    });

    await this.hostelRepo.updateHostel({
      hostelId: hostel.hostelId,
      onboardingStatus: nextOnboardingStatus,
      now,
      domainVerificationPatch: {
        domainId: domain.domainId,
        verificationStatus: 'VERIFIED',
        verifiedAt: now,
      },
    });

    await this.hostelRepo.recordAuditEvent({
      actorPlatformUserId: input.actorUserId,
      hostelId: hostel.hostelId,
      action: 'HOSTEL_DOMAIN_VERIFIED',
      targetEntity: 'hostel_domains',
      targetEntityId: domain.domainId,
      requestId: input.requestId ?? null,
      sourceIp: input.sourceIp ?? null,
      metadata: {
        hostname: domain.hostname,
        txtRecordName: challenge.txtRecordName,
        onboardingStatus: nextOnboardingStatus,
      },
    });

    return {
      verified: true,
      message: `Domain ${domain.hostname} verified via DNS TXT ownership proof.`,
      challenge: {
        ...challenge,
        verificationStatus: 'VERIFIED',
        verifiedAt: now.toISOString(),
      },
    };
  }
}
