import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '@worker/types/context';

/** Assigns a server-side request correlation ID for safe audit/diagnostic tracing. */
export const requestIdMiddleware: MiddlewareHandler<AppEnv> = async (
  c,
  next
) => {
  const requestId = crypto.randomUUID();
  c.set('requestId', requestId);
  c.header('x-request-id', requestId);
  await next();
};
