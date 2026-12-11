import { eq } from 'drizzle-orm';
import type { ControlDatabase } from '@worker/database/control/client';
import { hostels } from '@worker/database/control/schema';
import type { HostelLifecycleStatus } from '@worker/types/context';

export interface HostelRegistrySummary {
  readonly id: string;
  readonly slug: string;
  readonly displayName: string;
  readonly status: HostelLifecycleStatus;
  readonly neonProjectRef: string | null;
  readonly r2StoragePrefix: string;
}

export interface TenantRegistryRepository {
  findById(hostelId: string): Promise<HostelRegistrySummary | null>;
}

export class DrizzleTenantRegistryRepository
  implements TenantRegistryRepository
{
  constructor(private readonly controlDb: ControlDatabase) {}

  async findById(hostelId: string): Promise<HostelRegistrySummary | null> {
    const rows = await this.controlDb
      .select({
        id: hostels.id,
        slug: hostels.slug,
        displayName: hostels.displayName,
        status: hostels.status,
        neonProjectRef: hostels.neonProjectRef,
        r2StoragePrefix: hostels.r2StoragePrefix,
      })
      .from(hostels)
      .where(eq(hostels.id, hostelId))
      .limit(1);

    return rows[0] ?? null;
  }
}
