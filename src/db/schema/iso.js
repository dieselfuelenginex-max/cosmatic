import { boolean, char, check, pgTable, smallint, text } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// DB-01 — ISO domain. RLS: GLOBAL_READ.
export const currencies = pgTable(
  'currencies',
  {
    code: char('code', { length: 3 }).primaryKey(),
    name: text('name').notNull(),
    minorUnitExponent: smallint('minor_unit_exponent').notNull(),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [
    check('currencies_exponent_range', sql`${t.minorUnitExponent} BETWEEN 0 AND 3`),
  ],
);
