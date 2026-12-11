/**
 * Base operational error with safe client-facing message and machine-readable code.
 * Never include database connection strings, credentials, or internal stack traces in `message`.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(code: string, message: string, statusCode: number) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class InvalidHostnameError extends AppError {
  constructor(message = 'The request Host header is missing or malformed.') {
    super('INVALID_HOSTNAME', message, 400);
  }
}

export class UnknownDomainError extends AppError {
  constructor(message = 'This domain is not registered on the platform.') {
    super('UNKNOWN_DOMAIN', message, 404);
  }
}

export class UnverifiedDomainError extends AppError {
  constructor(
    message = 'This custom domain is pending verification or disabled.'
  ) {
    super('UNVERIFIED_DOMAIN', message, 403);
  }
}

export class TenantSuspendedError extends AppError {
  constructor(message = 'This hostel portal is currently unavailable.') {
    super('TENANT_SUSPENDED', message, 403);
  }
}

export class TenantContextMissingError extends AppError {
  constructor(
    message = 'Tenant context is required for hostel-scoped routes.'
  ) {
    super('TENANT_CONTEXT_MISSING', message, 403);
  }
}

export class PlaneIsolationError extends AppError {
  constructor(
    message = 'Route is not accessible from the current execution plane.'
  ) {
    super('PLANE_ISOLATION_VIOLATION', message, 403);
  }
}

export class SecretUnavailableError extends AppError {
  constructor(
    message = 'Secret provider is not configured for runtime credential resolution.'
  ) {
    super('SECRET_PROVIDER_UNCONFIGURED', message, 503);
  }
}

export class DatabaseConfigurationError extends AppError {
  constructor(
    message = 'Database configuration for this context is missing or inactive.'
  ) {
    super('DATABASE_CONFIGURATION_ERROR', message, 503);
  }
}

export class StorageValidationError extends AppError {
  constructor(message = 'Invalid file upload or storage key.') {
    super('STORAGE_VALIDATION_ERROR', message, 400);
  }
}

export class StorageAuthorizationError extends AppError {
  constructor(
    message = 'You are not authorized to access this storage resource.'
  ) {
    super('STORAGE_AUTHORIZATION_ERROR', message, 403);
  }
}

export class StorageQuotaExceededError extends AppError {
  constructor(
    message = 'Upload exceeds the allocated storage quota.'
  ) {
    super('STORAGE_QUOTA_EXCEEDED', message, 413);
  }
}

export class StorageUnavailableError extends AppError {
  constructor(
    message = 'Object storage binding is not configured.'
  ) {
    super('STORAGE_UNAVAILABLE', message, 503);
  }
}

export class StorageNotFoundError extends AppError {
  constructor(message = 'Requested file was not found.') {
    super('STORAGE_NOT_FOUND', message, 404);
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = 'Authentication is required.') {
    super('UNAUTHENTICATED', message, 401);
  }
}

export class InvalidCredentialsError extends AppError {
  constructor(message = 'Invalid credentials.') {
    super('INVALID_CREDENTIALS', message, 401);
  }
}

export class ForbiddenRoleError extends AppError {
  constructor(
    message = 'You do not have permission to access this portal resource.'
  ) {
    super('FORBIDDEN_ROLE', message, 403);
  }
}

export class CsrfValidationError extends AppError {
  constructor(message = 'Invalid or missing CSRF verification token.') {
    super('CSRF_VALIDATION_FAILED', message, 403);
  }
}

export class BootstrapStateError extends AppError {
  constructor(
    message = 'Super Master account state prevents automatic bootstrap.'
  ) {
    super('BOOTSTRAP_CONFLICT', message, 409);
  }
}

export class MissingConfigurationError extends AppError {
  constructor(message = 'Required server configuration is missing.') {
    super('MISSING_CONFIGURATION', message, 503);
  }
}

export class RateLimitExceededError extends AppError {
  readonly retryAfterSeconds: number;

  constructor(
    retryAfterSeconds: number,
    message = 'Too many failed sign-in attempts. Please wait and try again later.'
  ) {
    super('TOO_MANY_REQUESTS', message, 429);
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}
