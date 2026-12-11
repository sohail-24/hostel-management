import { neon, Pool } from '@neondatabase/serverless';
import {
  drizzle as drizzleHttp,
  type NeonHttpDatabase,
} from 'drizzle-orm/neon-http';
import {
  drizzle as drizzleServerless,
  type NeonDatabase,
} from 'drizzle-orm/neon-serverless';
import * as hostelRelations from './relations';
import * as hostelSchema from './schema';

export const fullHostelSchema = {
  ...hostelSchema,
  ...hostelRelations,
};

export type HostelSchema = typeof fullHostelSchema;
export type HostelDatabase =
  | NeonHttpDatabase<HostelSchema>
  | NeonDatabase<HostelSchema>;

export interface HostelDatabaseHandle {
  readonly tenantId: string;
  readonly db: HostelDatabase;
  close(): Promise<void>;
}

/**
 * Creates a stateless HTTP-backed Drizzle client for a single hostel Neon project.
 * Suitable for Cloudflare Workers single-query / non-interactive request handling.
 */
export function createHostelHttpClient(
  tenantId: string,
  connectionUrl: string
): HostelDatabaseHandle {
  const sqlClient = neon(connectionUrl);
  const db = drizzleHttp(sqlClient, { schema: fullHostelSchema });

  return {
    tenantId,
    db,
    async close() {
      // Stateless fetch client has no persistent socket to close.
    },
  };
}

/**
 * Creates a request-scoped WebSocket Pool Drizzle client for a single hostel Neon project.
 * Suitable when interactive SQL transactions are required; MUST be closed in a `finally` block
 * and NEVER shared across tenants or requests.
 */
export function createHostelWebSocketClient(
  tenantId: string,
  connectionUrl: string
): HostelDatabaseHandle {
  const pool = new Pool({ connectionString: connectionUrl });
  const db = drizzleServerless(pool, { schema: fullHostelSchema });

  return {
    tenantId,
    db,
    async close() {
      await pool.end();
    },
  };
}
