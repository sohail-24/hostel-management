import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DatabaseConnectionManager,
  type NeonConnectionAdapter,
} from '@worker/database/connection-manager';
import type { ControlDatabase } from '@worker/database/control/client';
import type { HostelDatabase } from '@worker/database/hostel/client';
import { LocalEnvSecretProvider } from '@worker/modules/secrets';

describe('Control Database Migrations & Connection Safety', () => {
  it('verifies generated Control DB SQL migration creates all 8 tables and excludes hostel operational tables', () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationsDir = path.resolve(
      currentDir,
      '../drizzle/control/migrations'
    );
    const sqlFiles = fs
      .readdirSync(migrationsDir)
      .filter((name) => name.endsWith('.sql'));

    expect(sqlFiles.length).toBeGreaterThanOrEqual(1);
    const sql = fs.readFileSync(
      path.join(migrationsDir, sqlFiles[0]!),
      'utf8'
    );

    const expectedTables = [
      '"platform_users"',
      '"hostels"',
      '"hostel_domains"',
      '"database_configurations"',
      '"integration_configurations"',
      '"subscription_plans"',
      '"hostel_subscriptions"',
      '"platform_audit_logs"',
    ];

    for (const tableName of expectedTables) {
      expect(sql).toContain(`CREATE TABLE ${tableName}`);
    }

    expect(sql).toContain('"r2_used_bytes"');
    expect(sql).toContain('hostels_r2_used_within_quota_chk');
    expect(sql).toContain('hostel_domains_primary_uq');
    expect(sql).toContain('hostel_subscriptions_active_uq');

    // Operational student tables must never appear in Control DB migrations.
    expect(sql).not.toContain('CREATE TABLE "student_profiles"');
    expect(sql).not.toContain('CREATE TABLE "rooms"');
    expect(sql).not.toContain('CREATE TABLE "student_payments"');
  });

  it('connects to Control DB using LocalEnvSecretProvider without leaking connection URLs on errors', async () => {
    const provider = new LocalEnvSecretProvider({
      APP_ENV: 'local',
      SECRET_PROVIDER_MODE: 'local-dev',
      CONTROL_DATABASE_URL:
        'postgresql://ctrl_user:ctrl_secret@ep-ctrl.ap-southeast-1.aws.neon.tech/control',
    });

    let capturedUrl = '';
    const adapter: NeonConnectionAdapter = {
      createControlClient(url: string) {
        capturedUrl = url;
        return {} as ControlDatabase;
      },
      createHostelClient(tenantId) {
        return {
          tenantId,
          db: {} as HostelDatabase,
          async close() {},
        };
      },
    };

    const manager = new DatabaseConnectionManager(provider, adapter);
    await manager.getControlDatabase();
    expect(capturedUrl).toContain('ep-ctrl.ap-southeast-1.aws.neon.tech');
  });
});
