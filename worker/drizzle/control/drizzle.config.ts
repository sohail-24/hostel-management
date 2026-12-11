import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'drizzle-kit';

function readDevVar(key: string): string | undefined {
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
    const k = trimmed.slice(0, eqIdx).trim();
    if (k === key) {
      return trimmed.slice(eqIdx + 1).trim();
    }
  }
  return undefined;
}

const controlDbUrl = readDevVar('CONTROL_DATABASE_URL');

/**
 * Drizzle Kit configuration for the Platform Control Database ONLY.
 * Never combine with individual hostel schemas.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/control/schema.ts',
  out: './drizzle/control/migrations',
  ...(controlDbUrl ? { dbCredentials: { url: controlDbUrl } } : {}),
  strict: true,
  verbose: true,
});
