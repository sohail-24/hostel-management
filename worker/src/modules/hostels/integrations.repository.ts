import { and, eq } from 'drizzle-orm';
import type { ControlDatabase } from '@worker/database/control/client';
import { integrationConfigurations } from '@worker/database/control/schema';

export type SupportedHostelIntegrationProvider =
  | 'RESEND'
  | 'RAZORPAY_STUDENT_FEES'
  | 'WHATSAPP_BUSINESS'
  | 'CLOUDFLARE_R2';

export interface HostelIntegrationRecord {
  readonly id: string;
  readonly hostelId: string;
  readonly provider: SupportedHostelIntegrationProvider;
  readonly secretReference: string;
  readonly encryptedEnvelope: string | null;
  readonly keyVersion: string | null;
  readonly publicMetadata: Record<string, unknown> | null;
  readonly status: 'PENDING' | 'ACTIVE' | 'DISABLED';
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface HostelIntegrationRepository {
  listByHostelId(hostelId: string): Promise<HostelIntegrationRecord[]>;
  findByHostelAndProvider(
    hostelId: string,
    provider: SupportedHostelIntegrationProvider
  ): Promise<HostelIntegrationRecord | null>;
  upsert(input: {
    id: string;
    hostelId: string;
    provider: SupportedHostelIntegrationProvider;
    secretReference: string;
    encryptedEnvelope: string | null;
    keyVersion: string | null;
    publicMetadata: Record<string, unknown> | null;
    status: 'PENDING' | 'ACTIVE' | 'DISABLED';
    now: Date;
  }): Promise<HostelIntegrationRecord>;
  deleteByHostelAndProvider(
    hostelId: string,
    provider: SupportedHostelIntegrationProvider
  ): Promise<boolean>;
}

export class DrizzleHostelIntegrationRepository
  implements HostelIntegrationRepository
{
  constructor(private readonly controlDb: ControlDatabase) {}

  async listByHostelId(hostelId: string): Promise<HostelIntegrationRecord[]> {
    const rows = await this.controlDb
      .select()
      .from(integrationConfigurations)
      .where(
        and(
          eq(integrationConfigurations.scope, 'HOSTEL'),
          eq(integrationConfigurations.hostelId, hostelId)
        )
      );

    return rows
      .filter(
        (r) =>
          r.hostelId !== null &&
          (r.provider === 'RESEND' ||
            r.provider === 'RAZORPAY_STUDENT_FEES' ||
            r.provider === 'WHATSAPP_BUSINESS' ||
            r.provider === 'CLOUDFLARE_R2')
      )
      .map((r) => ({
        id: r.id,
        hostelId: r.hostelId!,
        provider: r.provider as SupportedHostelIntegrationProvider,
        secretReference: r.secretReference,
        encryptedEnvelope: r.encryptedEnvelope,
        keyVersion: r.keyVersion,
        publicMetadata: r.publicMetadata,
        status: r.status,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
  }

  async findByHostelAndProvider(
    hostelId: string,
    provider: SupportedHostelIntegrationProvider
  ): Promise<HostelIntegrationRecord | null> {
    const rows = await this.controlDb
      .select()
      .from(integrationConfigurations)
      .where(
        and(
          eq(integrationConfigurations.scope, 'HOSTEL'),
          eq(integrationConfigurations.hostelId, hostelId),
          eq(integrationConfigurations.provider, provider)
        )
      )
      .limit(1);

    const row = rows[0];
    if (!row || !row.hostelId) return null;
    return {
      id: row.id,
      hostelId: row.hostelId,
      provider: row.provider as SupportedHostelIntegrationProvider,
      secretReference: row.secretReference,
      encryptedEnvelope: row.encryptedEnvelope,
      keyVersion: row.keyVersion,
      publicMetadata: row.publicMetadata,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async upsert(input: {
    id: string;
    hostelId: string;
    provider: SupportedHostelIntegrationProvider;
    secretReference: string;
    encryptedEnvelope: string | null;
    keyVersion: string | null;
    publicMetadata: Record<string, unknown> | null;
    status: 'PENDING' | 'ACTIVE' | 'DISABLED';
    now: Date;
  }): Promise<HostelIntegrationRecord> {
    const existing = await this.findByHostelAndProvider(
      input.hostelId,
      input.provider
    );

    if (existing) {
      await this.controlDb
        .update(integrationConfigurations)
        .set({
          encryptedEnvelope: input.encryptedEnvelope,
          keyVersion: input.keyVersion,
          publicMetadata: input.publicMetadata,
          status: input.status,
          updatedAt: input.now,
        })
        .where(eq(integrationConfigurations.id, existing.id));

      return (await this.findByHostelAndProvider(
        input.hostelId,
        input.provider
      ))!;
    }

    await this.controlDb.insert(integrationConfigurations).values({
      id: input.id,
      scope: 'HOSTEL',
      hostelId: input.hostelId,
      provider: input.provider,
      secretReference: input.secretReference,
      encryptedEnvelope: input.encryptedEnvelope,
      keyVersion: input.keyVersion,
      publicMetadata: input.publicMetadata,
      status: input.status,
      createdAt: input.now,
      updatedAt: input.now,
    });

    return (await this.findByHostelAndProvider(
      input.hostelId,
      input.provider
    ))!;
  }

  async deleteByHostelAndProvider(
    hostelId: string,
    provider: SupportedHostelIntegrationProvider
  ): Promise<boolean> {
    const existing = await this.findByHostelAndProvider(hostelId, provider);
    if (!existing) return false;
    await this.controlDb
      .delete(integrationConfigurations)
      .where(eq(integrationConfigurations.id, existing.id));
    return true;
  }
}
