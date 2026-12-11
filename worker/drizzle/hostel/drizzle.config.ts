import { defineConfig } from 'drizzle-kit';

/**
 * Reusable Drizzle Kit configuration for every independent Hostel Neon Project.
 * Applied separately to each hostel's isolated Neon database during provisioning/migrations.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/hostel/schema.ts',
  out: './drizzle/hostel/migrations',
  strict: true,
  verbose: true,
});
