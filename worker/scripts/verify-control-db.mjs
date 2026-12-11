import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

function readDevVar(key) {
  if (process.env[key]) {
    return process.env[key];
  }

  const devVarsPath = path.resolve(process.cwd(), '.dev.vars');
  if (!fs.existsSync(devVarsPath)) {
    return undefined;
  }

  const lines = fs.readFileSync(devVarsPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    if (trimmed.slice(0, eqIdx).trim() === key) {
      return trimmed.slice(eqIdx + 1).trim();
    }
  }
  return undefined;
}

const EXPECTED_CONTROL_TABLES = [
  'auth_rate_limits',
  'database_configurations',
  'database_health_checks',
  'hostel_domains',
  'hostel_subscriptions',
  'hostels',
  'integration_configurations',
  'platform_audit_logs',
  'platform_sessions',
  'platform_users',
  'subscription_audit_logs',
  'subscription_payment_webhooks',
  'subscription_payments',
  'subscription_plan_entitlements',
  'subscription_plan_versions',
  'subscription_plans',
  'subscription_renewals',
  'subscription_requests',
];

async function main() {
  const connectionUrl = readDevVar('CONTROL_DATABASE_URL');
  if (!connectionUrl) {
    console.error(
      'CONTROL_DATABASE_URL is not configured in worker/.dev.vars or environment.'
    );
    process.exit(1);
  }

  if (
    !connectionUrl.startsWith('postgres://') &&
    !connectionUrl.startsWith('postgresql://')
  ) {
    console.error('CONTROL_DATABASE_URL is not a valid PostgreSQL URL.');
    process.exit(1);
  }

  const sql = neon(connectionUrl);

  const versionRows = await sql`SELECT version() AS pg_version`;
  console.log('PostgreSQL connected:', versionRows[0]?.pg_version ?? 'unknown');

  const tableRows = await sql`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
    ORDER BY tablename
  `;
  const existingTables = tableRows.map((row) => row.tablename);
  console.log('Public tables found:', existingTables);

  const missingTables = EXPECTED_CONTROL_TABLES.filter(
    (name) => !existingTables.includes(name)
  );
  if (missingTables.length > 0) {
    console.error('Missing expected Control DB tables:', missingTables);
    process.exit(1);
  }

  // Non-destructive write/read/cleanup smoke check using platform_audit_logs.
  const probeId = crypto.randomUUID();
  await sql`
    INSERT INTO platform_audit_logs (
      id,
      actor_type,
      action,
      target_entity,
      target_entity_id,
      metadata
    )
    VALUES (
      ${probeId}::uuid,
      'SYSTEM',
      'STAGE_02C_CONNECTIVITY_PROBE',
      'platform_control_db',
      ${probeId},
      '{"source":"verify-control-db"}'::jsonb
    )
  `;

  const readBack = await sql`
    SELECT id, action
    FROM platform_audit_logs
    WHERE id = ${probeId}::uuid
  `;

  await sql`
    DELETE FROM platform_audit_logs
    WHERE id = ${probeId}::uuid
  `;

  if (readBack.length !== 1) {
    console.error('Control DB read/write verification failed.');
    process.exit(1);
  }

  console.log('Control DB read/write verification passed cleanly.');
}

main().catch((err) => {
  // Never print raw connection strings on error.
  const message =
    err instanceof Error
      ? err.message.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[REDACTED]')
      : 'Unknown database error';
  console.error('Control DB verification failed:', message);
  process.exit(1);
});
