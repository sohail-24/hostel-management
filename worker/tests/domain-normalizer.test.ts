import { describe, expect, it } from 'vitest';
import { normalizeHostname } from '@worker/modules/domains/normalizer';
import { InvalidHostnameError } from '@worker/types/errors';

describe('normalizeHostname', () => {
  it('normalizes uppercase hostnames, strips ports, and strips trailing dots', () => {
    expect(normalizeHostname('WWW.HostelA.COM')).toBe('www.hostela.com');
    expect(normalizeHostname('www.hostelb.in:443')).toBe('www.hostelb.in');
    expect(normalizeHostname('www.hostelc.com.')).toBe('www.hostelc.com');
    expect(normalizeHostname('  HostelD.Org.:8443  ')).toBe('hosteld.org');
  });

  it('rejects missing or empty host headers', () => {
    expect(() => normalizeHostname(undefined)).toThrow(InvalidHostnameError);
    expect(() => normalizeHostname(null)).toThrow(InvalidHostnameError);
    expect(() => normalizeHostname('   ')).toThrow(InvalidHostnameError);
  });

  it('rejects IPv4, IPv6, userinfo, paths, and spoofed delimiters', () => {
    expect(() => normalizeHostname('127.0.0.1')).toThrow(InvalidHostnameError);
    expect(() => normalizeHostname('[::1]')).toThrow(InvalidHostnameError);
    expect(() => normalizeHostname('admin@www.hostela.com')).toThrow(
      InvalidHostnameError
    );
    expect(() => normalizeHostname('www.hostela.com/path')).toThrow(
      InvalidHostnameError
    );
    expect(() => normalizeHostname('www.hostela.com, evil.com')).toThrow(
      InvalidHostnameError
    );
    expect(() => normalizeHostname('www..hostela.com')).toThrow(
      InvalidHostnameError
    );
  });

  it('rejects invalid ports and single-label tenant hostnames', () => {
    expect(() => normalizeHostname('www.hostela.com:99999')).toThrow(
      InvalidHostnameError
    );
    expect(() => normalizeHostname('www.hostela.com:abc')).toThrow(
      InvalidHostnameError
    );
    expect(() => normalizeHostname('localhost')).toThrow(InvalidHostnameError);
    expect(normalizeHostname('localhost', { allowSingleLabel: true })).toBe(
      'localhost'
    );
  });
});
