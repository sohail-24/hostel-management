import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { normalizeHostname } from '@worker/modules/domains/normalizer';
import type { AppEnv } from '@worker/types/context';
import { CsrfValidationError } from '@worker/types/errors';
import { constantTimeEqualStrings } from './password';

export const PLATFORM_SESSION_COOKIE = 'hm_platform_session';
export const TENANT_SESSION_COOKIE = 'hm_tenant_session';
export const SESSION_IDLE_TIMEOUT_SECONDS = 60 * 60 * 24 * 7; // 7 days idle timeout
export const SESSION_ABSOLUTE_MAX_SECONDS = 60 * 60 * 24 * 30; // 30 days absolute maximum
export const SESSION_TTL_SECONDS = SESSION_ABSOLUTE_MAX_SECONDS;
export const SESSION_TOUCH_INTERVAL_SECONDS = 60 * 5; // throttle last_seen_at writes to every 5m

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** Generates a 256-bit cryptographically random opaque token. */
export function generateOpaqueToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/** Computes SHA-256 hex digest so raw session/CSRF tokens are never persisted in DB. */
export async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoded));
  let hex = '';
  for (let i = 0; i < digest.length; i += 1) {
    hex += digest[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export function shouldUseSecureCookie(c: Context<AppEnv>): boolean {
  const appEnv = (c.env.APP_ENV ?? '').toLowerCase();
  if (appEnv === 'production') {
    return true;
  }

  const cfVisitor = c.req.header('cf-visitor')?.toLowerCase() ?? '';
  if (cfVisitor.includes('"https"')) {
    return true;
  }

  const forwardedProto = (c.req.header('x-forwarded-proto') ?? '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === 'https') {
    return true;
  }

  try {
    const url = new URL(c.req.url);
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function applyNoStoreHeaders(c: Context<AppEnv>): void {
  c.header('Cache-Control', 'no-store, private');
  c.header('Pragma', 'no-cache');
}

export function readSessionCookie(
  c: Context<AppEnv>,
  cookieName: string
): string | undefined {
  return getCookie(c, cookieName);
}

export function getTenantCookiePath(tenantContext: {
  resolutionMode?: 'DOMAIN' | 'DEV_SLUG';
  tenantSlug: string;
}): string {
  if (tenantContext.resolutionMode === 'DEV_SLUG') {
    return `/api/dev/hostels/${tenantContext.tenantSlug}`;
  }
  return '/api/tenant';
}

export function writeSessionCookie(
  c: Context<AppEnv>,
  cookieName: string,
  cookiePath: string,
  rawToken: string,
  maxAgeSeconds: number = SESSION_IDLE_TIMEOUT_SECONDS
): void {
  setCookie(c, cookieName, rawToken, {
    path: cookiePath,
    httpOnly: true,
    sameSite: 'Lax',
    secure: shouldUseSecureCookie(c),
    maxAge: maxAgeSeconds,
  });
}

export function clearSessionCookie(
  c: Context<AppEnv>,
  cookieName: string,
  cookiePath: string
): void {
  deleteCookie(c, cookieName, {
    path: cookiePath,
    httpOnly: true,
    sameSite: 'Lax',
    secure: shouldUseSecureCookie(c),
  });
}

/**
 * Verifies Origin (or Referer if Origin absent) matches the canonical request Host.
 */
export function assertSameOriginIfPresent(
  c: Context<AppEnv>,
  expectedCanonicalHost: string
): void {
  const originHeader = c.req.header('origin');
  const refererHeader = c.req.header('referer');
  const candidate = originHeader ?? refererHeader;

  if (!candidate) {
    return;
  }

  let candidateHostname: string;
  try {
    const parsed = new URL(candidate);
    candidateHostname = normalizeHostname(parsed.hostname, {
      allowSingleLabel: true,
    });
  } catch {
    throw new CsrfValidationError('Invalid request Origin or Referer header.');
  }

  if (candidateHostname !== expectedCanonicalHost) {
    throw new CsrfValidationError('Cross-origin state-changing request rejected.');
  }
}

export async function assertCsrfToken(
  c: Context<AppEnv>,
  expectedCsrfTokenHash: string,
  expectedCanonicalHost: string
): Promise<void> {
  assertSameOriginIfPresent(c, expectedCanonicalHost);

  const provided = c.req.header('x-csrf-token')?.trim();
  if (!provided) {
    throw new CsrfValidationError();
  }

  const providedHash = await sha256Hex(provided);
  if (!constantTimeEqualStrings(providedHash, expectedCsrfTokenHash)) {
    throw new CsrfValidationError();
  }
}
