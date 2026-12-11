import { neon } from '@neondatabase/serverless';
import { drizzle as drizzleHttp, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import * as controlRelations from './relations';
import * as controlSchema from './schema';

export const fullControlSchema = {
  ...controlSchema,
  ...controlRelations,
};

export type ControlSchema = typeof fullControlSchema;
export type ControlDatabase = NeonHttpDatabase<ControlSchema>;

/**
 * Creates a request-scoped Drizzle client strictly bound to the Platform Control schema.
 * Callers must pass a connection string resolved securely by the SecretProvider.
 */
export function createControlDatabaseClient(
  connectionUrl: string
): ControlDatabase {
  const sqlClient = neon(connectionUrl);
  return drizzleHttp(sqlClient, { schema: fullControlSchema });
}
