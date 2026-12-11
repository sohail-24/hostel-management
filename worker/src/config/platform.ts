/**
 * Explicit route prefixes enforcing Control Plane vs. Tenant Plane isolation.
 */
export const ROUTE_PREFIXES = {
  HEALTH: '/health',
  PLATFORM: '/api/platform',
  TENANT: '/api/tenant',
  DEV_HOSTEL: '/api/dev/hostels',
} as const;

export function isPlatformControlHost(
  canonicalHost: string,
  controlHosts: ReadonlySet<string>
): boolean {
  return controlHosts.has(canonicalHost);
}
