import type { PortalRole } from '@/types/portal';

export interface AuthenticatedSessionInfo {
  readonly authenticated: true;
  readonly user: {
    readonly id: string;
    readonly email: string;
    readonly fullName: string;
    readonly role: 'SUPER_MASTER' | 'HOSTEL_ADMIN' | 'STUDENT';
    readonly studentCode?: string;
    readonly mustResetPassword?: boolean;
  };
  readonly tenant?: {
    readonly tenantId: string;
    readonly tenantSlug?: string;
    readonly displayName: string;
    readonly canonicalDomain: string;
  };
  readonly csrfToken: string;
  readonly expiresAt: string;
}

export class AuthApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 500, code = 'AUTH_ERROR') {
    super(message);
    this.name = 'AuthApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const EXPECTED_ROLE_BY_PORTAL: Record<
  PortalRole,
  'SUPER_MASTER' | 'HOSTEL_ADMIN' | 'STUDENT'
> = {
  'super-master': 'SUPER_MASTER',
  'hostel-admin': 'HOSTEL_ADMIN',
  student: 'STUDENT',
};

function getTenantApiPrefix(hostelSlug?: string): string {
  const trimmed = hostelSlug?.trim().toLowerCase();
  if (!trimmed) {
    return '/api/tenant';
  }
  return `/api/dev/hostels/${encodeURIComponent(trimmed)}`;
}

function getLoginEndpoint(role: PortalRole, hostelSlug?: string): string {
  switch (role) {
    case 'super-master':
      return '/api/platform/auth/login';
    case 'hostel-admin':
      return `${getTenantApiPrefix(hostelSlug)}/auth/admin/login`;
    case 'student':
      return `${getTenantApiPrefix(hostelSlug)}/auth/student/login`;
  }
}

function getSessionEndpoint(role: PortalRole, hostelSlug?: string): string {
  return role === 'super-master'
    ? '/api/platform/auth/session'
    : `${getTenantApiPrefix(hostelSlug)}/auth/session`;
}

function getLogoutEndpoint(role: PortalRole, hostelSlug?: string): string {
  return role === 'super-master'
    ? '/api/platform/auth/logout'
    : `${getTenantApiPrefix(hostelSlug)}/auth/logout`;
}

function assertExpectedTenantMatch(
  data: AuthenticatedSessionInfo,
  role: PortalRole,
  hostelSlug?: string
): void {
  const trimmedSlug = hostelSlug?.trim().toLowerCase();
  if (
    role !== 'super-master' &&
    trimmedSlug &&
    data.tenant?.tenantSlug &&
    data.tenant.tenantSlug !== trimmedSlug
  ) {
    throw new AuthApiError(
      'Authenticated session does not belong to the requested hostel.',
      403,
      'TENANT_MISMATCH'
    );
  }
}

async function parseErrorResponse(res: Response): Promise<AuthApiError> {
  try {
    const data = (await res.json()) as {
      error?: { code?: string; message?: string };
    };
    const code = data.error?.code ?? 'AUTH_ERROR';
    const message =
      data.error?.message ?? 'Authentication request could not be completed.';
    return new AuthApiError(message, res.status, code);
  } catch {
    return new AuthApiError(
      'Authentication service unavailable. Verify the backend server is running.',
      res.status || 503,
      'BACKEND_UNAVAILABLE'
    );
  }
}

async function performRequest(
  input: RequestInfo | URL,
  init: RequestInit
): Promise<Response> {
  try {
    return await fetch(input, {
      ...init,
      credentials: 'include',
    });
  } catch {
    throw new AuthApiError(
      'Authentication service unavailable. Start the backend server and try again.',
      503,
      'BACKEND_UNAVAILABLE'
    );
  }
}

export type HostEntryResolution =
  | { readonly plane: 'CONTROL_PLANE' }
  | {
      readonly plane: 'TENANT_PLANE';
      readonly tenant: {
        readonly displayName: string;
        readonly canonicalDomain: string;
      };
    };

export async function fetchHostEntryResolution(): Promise<HostEntryResolution> {
  const res = await performRequest('/api/entry', { method: 'GET' });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as HostEntryResolution;
}

export interface DevTenantAvailabilityInfo {
  readonly available: boolean;
  readonly tenantId: string;
  readonly tenantSlug: string;
  readonly displayName: string;
  readonly canonicalDomain: string;
}

export async function fetchDevTenantAvailability(
  hostelSlug: string
): Promise<DevTenantAvailabilityInfo> {
  const res = await performRequest(
    `${getTenantApiPrefix(hostelSlug)}/status`,
    { method: 'GET' }
  );

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return (await res.json()) as DevTenantAvailabilityInfo;
}

export async function loginPortal(
  role: PortalRole,
  identifier: string,
  password: string,
  hostelSlug?: string
): Promise<AuthenticatedSessionInfo> {
  const payload =
    role === 'student'
      ? { identifier, password }
      : { email: identifier, password };

  const res = await performRequest(getLoginEndpoint(role, hostelSlug), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = (await res.json()) as AuthenticatedSessionInfo;
  if (
    !data.authenticated ||
    data.user?.role !== EXPECTED_ROLE_BY_PORTAL[role]
  ) {
    throw new AuthApiError('Invalid authentication session.', 403, 'FORBIDDEN_ROLE');
  }
  assertExpectedTenantMatch(data, role, hostelSlug);

  return data;
}

export async function fetchPortalSession(
  role: PortalRole,
  hostelSlug?: string
): Promise<AuthenticatedSessionInfo> {
  const res = await performRequest(getSessionEndpoint(role, hostelSlug), {
    method: 'GET',
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = (await res.json()) as AuthenticatedSessionInfo;
  if (
    !data.authenticated ||
    data.user?.role !== EXPECTED_ROLE_BY_PORTAL[role]
  ) {
    throw new AuthApiError(
      'Session does not belong to this portal role.',
      403,
      'FORBIDDEN_ROLE'
    );
  }
  assertExpectedTenantMatch(data, role, hostelSlug);

  return data;
}

export async function changePortalPassword(
  csrfToken: string,
  input: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  },
  hostelSlug?: string
): Promise<{ passwordUpdated: boolean; reauthenticationRequired: boolean }> {
  const res = await performRequest(
    `${getTenantApiPrefix(hostelSlug)}/auth/change-password`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify(input),
    }
  );

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return (await res.json()) as {
    passwordUpdated: boolean;
    reauthenticationRequired: boolean;
  };
}

export async function logoutPortal(
  role: PortalRole,
  csrfToken: string,
  hostelSlug?: string
): Promise<void> {
  const res = await performRequest(getLogoutEndpoint(role, hostelSlug), {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
    },
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
}
