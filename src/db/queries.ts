import { and, asc, between, count, desc, eq, isNull, like, sql } from 'drizzle-orm';

import type { DayRange } from '@/lib/date';

import { db } from './client';
import { categories, entries } from './schema';

const sumAmount = sql<number>`coalesce(sum(${entries.amount}), 0)`.mapWith(Number);

/** Expense or income totals per category for a period, biggest first. */
export function totalsByCategory(type: 'EXPENSE' | 'INCOME', currency: string, range: DayRange) {
  return db
    .select({
      categoryId: categories.id,
      name: categories.name,
      icon: categories.icon,
      isEmoji: categories.isEmoji,
      color: categories.color,
      total: sumAmount,
    })
    .from(entries)
    .innerJoin(categories, eq(entries.categoryId, categories.id))
    .where(and(eq(entries.currency, currency), between(entries.epochDay, range.start, range.end), eq(categories.type, type)))
    .groupBy(categories.id)
    .orderBy(desc(sumAmount))
    .all();
}

export function activeCategories(type: 'EXPENSE' | 'INCOME') {
  return db
    .select()
    .from(categories)
    .where(and(eq(categories.type, type), isNull(categories.archivedAt)))
    .orderBy(asc(categories.position))
    .all();
}

export function entryCount(): number {
  return db.select({ n: count() }).from(entries).get()?.n ?? 0;
}

/* ---- Developer lab helpers (spikes S2/S3). Test rows are marked by note. ---- */

export const TEST_NOTE = '__lab_test__';

export function insertTestEntries(n: number, around: number): number {
  const cats = db.select({ id: categories.id }).from(categories).all();
  if (cats.length === 0) return 0;
  const now = Date.now();
  const rows = Array.from({ length: n }, (_, i) => ({
    amount: 1000 + ((i * 7919) % 50000),
    currency: 'BDT',
    categoryId: cats[i % cats.length]!.id,
    epochDay: around - (i % 365),
    note: TEST_NOTE,
    createdAt: now,
    updatedAt: now,
  }));
  db.transaction((tx) => {
    // SQLite limits variables per statement, so insert in chunks.
    for (let i = 0; i < rows.length; i += 500) tx.insert(entries).values(rows.slice(i, i + 500)).run();
  });
  return n;
}

export function deleteTestEntries(): void {
  db.delete(entries).where(like(entries.note, TEST_NOTE)).run();
}
