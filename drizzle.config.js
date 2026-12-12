import { defineConfig } from 'drizzle-kit';

// Slice 1 migrations are hand-numbered SQL files in ./migrations
// (0001_db01 .. 0004_rls_grants) so DB stages and custom RLS SQL
// stay explicit. This config is for future drizzle-kit generation.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.js',
  out: './migrations',
  dbCredentials: {
    url: process.env.DATABASE_MIGRATION_URL ?? 'postgres://localhost:5432/cosmatic',
  },
});
