import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { hashPassword } from '../src/security/password.ts';

function readDevVars(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) {
    return vars;
  }

  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return vars;
}

async function main() {
  const devVars = readDevVars(path.resolve(process.cwd(), '.dev.vars'));
  const controlUrl = (
    process.env.CONTROL_DATABASE_URL ||
    devVars.CONTROL_DATABASE_URL ||
    ''
  ).trim();
  const superEmail = (
    process.env.SUPER_MASTER_EMAIL ||
    devVars.SUPER_MASTER_EMAIL ||
    ''
  )
    .trim()
    .toLowerCase();
  const superPassword =
    process.env.SUPER_MASTER_PASSWORD || devVars.SUPER_MASTER_PASSWORD || '';

  if (!controlUrl) {
    console.error('Missing required variable: CONTROL_DATABASE_URL');
    process.exit(1);
  }
  if (!superEmail) {
    console.error('Missing required variable: SUPER_MASTER_EMAIL');
    process.exit(1);
  }
  if (!superPassword || !superPassword.trim()) {
    console.error('Missing required variable: SUPER_MASTER_PASSWORD');
    process.exit(1);
  }

  const sql = neon(controlUrl);

  const existing = await sql`
    SELECT id, status, password_hash
    FROM platform_users
    WHERE role = 'SUPER_MASTER'
    LIMIT 1
  `;

  if (existing.length > 0) {
    const row = existing[0];
    if (row.status !== 'ACTIVE' || !row.password_hash) {
      console.error(
        'Existing Super Master account is not active or lacks a valid password hash. Refusing to overwrite.'
      );
      process.exit(1);
    }

    const auditId = crypto.randomUUID();
    await sql`
      INSERT INTO platform_audit_logs (
        id,
        actor_platform_user_id,
        actor_type,
        action,
        target_entity,
        target_entity_id,
        metadata
      )
      VALUES (
        ${auditId}::uuid,
        ${row.id}::uuid,
        'SYSTEM',
        'SUPER_MASTER_BOOTSTRAP_SKIPPED_EXISTS',
        'platform_users',
        ${row.id},
        '{"source":"cli-bootstrap"}'::jsonb
      )
    `;

    console.log(
      `Super Master already initialized (id=${row.id}, status=${row.status}). Existing account preserved.`
    );
    return;
  }

  const passwordHash = await hashPassword(superPassword);
  const newUserId = crypto.randomUUID();

  await sql`
    INSERT INTO platform_users (
      id,
      email,
      full_name,
      role,
      password_hash,
      status
    )
    VALUES (
      ${newUserId}::uuid,
      ${superEmail},
      'Super Master',
      'SUPER_MASTER',
      ${passwordHash},
      'ACTIVE'
    )
  `;

  const auditId = crypto.randomUUID();
  await sql`
    INSERT INTO platform_audit_logs (
      id,
      actor_platform_user_id,
      actor_type,
      action,
      target_entity,
      target_entity_id,
      metadata
    )
    VALUES (
      ${auditId}::uuid,
      ${newUserId}::uuid,
      'SYSTEM',
      'SUPER_MASTER_BOOTSTRAPPED',
      'platform_users',
      ${newUserId},
      '{"source":"cli-bootstrap"}'::jsonb
    )
  `;

  console.log(`Super Master bootstrapped cleanly (id=${newUserId}).`);
}

main().catch((err) => {
  const safeMessage =
    err instanceof Error
      ? err.message.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[REDACTED]')
      : 'Unknown bootstrap error';
  console.error('Super Master bootstrap failed:', safeMessage);
  process.exit(1);
});
