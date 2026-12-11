import { InvalidHostnameError } from '@worker/types/errors';

const MAX_HOSTNAME_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;
const HOSTNAME_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/;

export interface NormalizeHostnameOptions {
  /**
   * When true, permits single-label internal hosts (e.g. local dev/test hostnames).
   * Production custom domains must have at least two DNS labels (e.g. www.hostela.com).
   */
  allowSingleLabel?: boolean;
}

/**
 * Strictly parses and normalizes an incoming HTTP Host header value.
 * - Rejects whitespace, credentials (`@`), paths, IPv4/IPv6 literals, and malformed labels.
 * - Strips optional `:port` and a single trailing FQDN dot.
 * - Lowercases ASCII characters for canonical lookup.
 */
export function normalizeHostname(
  rawHostHeader: string | null | undefined,
  options: NormalizeHostnameOptions = {}
): string {
  if (!rawHostHeader) {
    throw new InvalidHostnameError('Missing Host header.');
  }

  const trimmed = rawHostHeader.trim();
  if (!trimmed) {
    throw new InvalidHostnameError('Empty Host header.');
  }

  // Reject characters used in URL spoofing, header smuggling, or IPv6 literals.
  if (
    /[\s/@\\?#[\]]/.test(trimmed) ||
    trimmed.includes('..') ||
    trimmed.includes(',')
  ) {
    throw new InvalidHostnameError('Malformed characters in Host header.');
  }

  const colonParts = trimmed.split(':');
  if (colonParts.length > 2) {
    throw new InvalidHostnameError('Invalid port specification in Host header.');
  }

  let hostPart = colonParts[0] ?? '';
  const portPart = colonParts[1];

  if (portPart !== undefined) {
    if (!/^\d{1,5}$/.test(portPart)) {
      throw new InvalidHostnameError('Invalid port number in Host header.');
    }
    const portNum = Number(portPart);
    if (portNum < 1 || portNum > 65535) {
      throw new InvalidHostnameError('Port number out of valid range.');
    }
  }

  if (hostPart.endsWith('.')) {
    hostPart = hostPart.slice(0, -1);
  }

  const canonical = hostPart.toLowerCase();

  if (!canonical || canonical.length > MAX_HOSTNAME_LENGTH) {
    throw new InvalidHostnameError('Hostname length is out of bounds.');
  }

  if (IPV4_REGEX.test(canonical)) {
    throw new InvalidHostnameError(
      'IP address literals are not permitted as hostel domains.'
    );
  }

  const labels = canonical.split('.');
  if (!options.allowSingleLabel && labels.length < 2) {
    throw new InvalidHostnameError(
      'Custom domains must be fully qualified hostnames.'
    );
  }

  for (const label of labels) {
    if (
      !label ||
      label.length > MAX_LABEL_LENGTH ||
      !HOSTNAME_LABEL_REGEX.test(label)
    ) {
      throw new InvalidHostnameError('Invalid DNS label in hostname.');
    }
  }

  return canonical;
}
