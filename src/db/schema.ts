import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * Mirrors the CoinPie v2 backup so imports are a straight copy, plus a
 * currency on every money row. Amounts are whole minor units (paisa for BDT).
 * Dates are epoch days (see src/lib/date.ts). Timestamps are ms since epoch.
 */

export const categories = sqliteTable(
  'categories',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    type: text('type', { enum: ['EXPENSE', 'INCOME'] }).notNull(),
    /** Icon key from our icon set, or the emoji itself when isEmoji. */
    icon: text('icon').notNull(),
    isEmoji: integer('is_emoji', { mode: 'boolean' }).notNull().default(false),
    /** "#RRGGBB" */
    color: text('color').notNull(),
    position: integer('position').notNull(),
    /** Archived instead of deleted, so old entries keep their name and icon. */
    archivedAt: integer('archived_at'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    // No two active categories of the same type with the same name.
    uniqueIndex('categories_active_name').on(t.type, t.name).where(sql`archived_at IS NULL`),
  ],
);

export const entries = sqliteTable(
  'entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('BDT'),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id),
    epochDay: integer('epoch_day').notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('entries_day').on(t.currency, t.epochDay),
    index('entries_category_day').on(t.categoryId, t.epochDay),
  ],
);

export const people = sqliteTable('people', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  phone: text('phone'),
  createdAt: integer('created_at').notNull(),
});

export const loanEntries = sqliteTable(
  'loan_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    personId: integer('person_id')
      .notNull()
      .references(() => people.id),
    /** GAVE = you lent / repaid; GOT = you borrowed / were repaid. */
    dir: text('dir', { enum: ['GAVE', 'GOT'] }).notNull(),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('BDT'),
    epochDay: integer('epoch_day').notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('loan_entries_person').on(t.personId),
    index('loan_entries_day').on(t.currency, t.epochDay),
  ],
);

export const meta = sqliteTable('meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export type Category = typeof categories.$inferSelect;
export type Entry = typeof entries.$inferSelect;
export type Person = typeof people.$inferSelect;
export type LoanEntry = typeof loanEntries.$inferSelect;
