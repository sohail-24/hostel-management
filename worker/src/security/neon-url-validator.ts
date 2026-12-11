import { AppError } from '@worker/types/errors';

export class InvalidDatabaseUrlError extends AppError {
  constructor(message: string) {
    super('INVALID_DATABASE_URL', message, 400);
  }
}

export interface ValidatedNeonUrlMetadata {
  readonly normalizedUrl: string;
  readonly endpointHost: string;
  readonly neonProjectId: string;
  readonly databaseName: string;
  readonly regionLabel: string | null;
}

const APPROVED_NEON_HOST_REGEX =
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech$/;
const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const ALLOWED_SSL_MODES = new Set(['require', 'verify-ca', 'verify-full']);
const KNOWN_NEON_REGIONS = new Set([
  'us-east-1',
  'us-east-2',
  'us-west-2',
  'eu-central-1',
  'eu-west-2',
  'ap-southeast-1',
  'ap-southeast-2',
  'sa-east-1',
  'eastus2',
  'westus3',
  'germanywestcentral',
]);

function extractNeonRegion(hostname: string): string | null {
  const labels = hostname.split('.');
  for (const label of labels) {
    if (KNOWN_NEON_REGIONS.has(label)) {
      return label;
    }
  }
  return null;
}

/**
 * Strictly validates a Neon PostgreSQL connection URL against SSRF and TLS rules.
 * - Allows ONLY `postgres://` or `postgresql://` schemes.
 * - Rejects whitespace, localhost, private/link-local IPs, arbitrary non-Neon hosts, and non-5432 ports.
 * - Requires TLS (`sslmode=require|verify-ca|verify-full`).
 * - Returns safe non-secret identity metadata only (never logs credentials).
 */
export function validateNeonConnectionUrl(
  rawUrl: string
): ValidatedNeonUrlMetadata {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\s\r\n\0]/.test(trimmed)) {
    throw new InvalidDatabaseUrlError(
      'Database connection URL must not be empty or contain whitespace.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidDatabaseUrlError(
      'Database connection URL format is invalid.'
    );
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new InvalidDatabaseUrlError(
      'Database URL must use the postgres:// or postgresql:// protocol.'
    );
  }

  if (!parsed.username || !parsed.password) {
    throw new InvalidDatabaseUrlError(
      'Database URL must include database username and password credentials.'
    );
  }

  const dbName = parsed.pathname.replace(/^\/+/, '').trim();
  if (!dbName || dbName.includes('/') || dbName.length > 128) {
    throw new InvalidDatabaseUrlError(
      'Database URL must specify a valid PostgreSQL database name.'
    );
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    IPV4_REGEX.test(host) ||
    host.includes(':')
  ) {
    throw new InvalidDatabaseUrlError(
      'Localhost, IP addresses, and private network hostnames are prohibited.'
    );
  }

  if (!APPROVED_NEON_HOST_REGEX.test(host)) {
    throw new InvalidDatabaseUrlError(
      'Connection hostname must belong to an approved *.neon.tech PostgreSQL endpoint.'
    );
  }

  if (parsed.port && parsed.port !== '5432') {
    throw new InvalidDatabaseUrlError(
      'Only standard PostgreSQL port 5432 is permitted.'
    );
  }

  const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase() ?? '';
  if (!ALLOWED_SSL_MODES.has(sslMode)) {
    throw new InvalidDatabaseUrlError(
      'TLS is mandatory: sslmode must be set to require, verify-ca, or verify-full.'
    );
  }

  const firstLabel = host.split('.')[0] ?? host;
  const neonProjectId = firstLabel.replace(/-pooler$/, '');

  return {
    normalizedUrl: trimmed,
    endpointHost: host,
    neonProjectId,
    databaseName: dbName,
    regionLabel: extractNeonRegion(host),
  };
}
