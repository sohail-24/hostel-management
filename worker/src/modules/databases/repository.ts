import { eq } from 'drizzle-orm';
import type { ControlDatabase } from '@worker/database/control/client';
import { databaseConfigurations } from '@worker/database/control/schema';
import type { DatabaseConfigurationReference } from '@worker/types/context';

export interface DatabaseConfigurationRepository {
  findByHostelId(
    hostelId: string
  ): Promise<DatabaseConfigurationReference | null>;
}

export class DrizzleDatabaseConfigurationRepository
  implements DatabaseConfigurationRepository
{
  constructor(private readonly controlDb: ControlDatabase) {}

  async findByHostelId(
    hostelId: string
  ): Promise<DatabaseConfigurationReference | null> {
    const rows = await this.controlDb
      .select({
        id: databaseConfigurations.id,
        neonProjectId: databaseConfigurations.neonProjectId,
        neonBranchId: databaseConfigurations.neonBranchId,
        databaseName: databaseConfigurations.databaseName,
        secretReference: databaseConfigurations.secretReference,
        keyVersion: databaseConfigurations.keyVersion,
        driverMode: databaseConfigurations.driverMode,
        status: databaseConfigurations.status,
      })
      .from(databaseConfigurations)
      .where(eq(databaseConfigurations.hostelId, hostelId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return null;
    }

    return {
      id: row.id,
      neonProjectId: row.neonProjectId,
      neonBranchId: row.neonBranchId ?? null,
      databaseName: row.databaseName,
      secretReference: row.secretReference,
      keyVersion: row.keyVersion ?? null,
      driverMode: row.driverMode,
      status: row.status,
    };
  }
}
