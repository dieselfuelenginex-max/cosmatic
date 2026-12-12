import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema/index.js';

let pool;
let db;

/** Lazy pg Pool — created on first use, never at import time. */
export function getPool(databaseUrl) {
  if (!pool) {
    const url = databaseUrl ?? process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is not set');
    }
    pool = new pg.Pool({ connectionString: url });
  }
  return pool;
}

export function getDb(databaseUrl) {
  if (!db) {
    db = drizzle(getPool(databaseUrl), { schema });
  }
  return db;
}

export async function closeDb() {
  if (pool) {
    await pool.end();
    pool = undefined;
    db = undefined;
  }
}
