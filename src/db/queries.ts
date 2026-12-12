import { and, asc, between, count, desc, eq, isNull, like, lt, sql } from 'drizzle-orm';

import type { DayRange } from '@/lib/date';

import { db } from './client';
import { categories, entries, loanEntries, people } from './schema';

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

const sumLoan = sql<number>`coalesce(sum(${loanEntries.amount}), 0)`.mapWith(Number);

export type Totals = { income: number; expense: number; lent: number; gotBack: number };

/** Income, expenses and loan money for one currency, either in a period or before a day. */
function totals(currency: string, entryDay: ReturnType<typeof between>, loanDay: ReturnType<typeof between>): Totals {
  const byType = db
    .select({ type: categories.type, total: sumAmount })
    .from(entries)
    .innerJoin(categories, eq(entries.categoryId, categories.id))
    .where(and(eq(entries.currency, currency), entryDay))
    .groupBy(categories.type)
    .all();
  const byDir = db
    .select({ dir: loanEntries.dir, total: sumLoan })
    .from(loanEntries)
    .where(and(eq(loanEntries.currency, currency), loanDay))
    .groupBy(loanEntries.dir)
    .all();
  return {
    income: byType.find((r) => r.type === 'INCOME')?.total ?? 0,
    expense: byType.find((r) => r.type === 'EXPENSE')?.total ?? 0,
    lent: byDir.find((r) => r.dir === 'GAVE')?.total ?? 0,
    gotBack: byDir.find((r) => r.dir === 'GOT')?.total ?? 0,
  };
}

/**
 * Loans count in the balance (decided 10 Dec 2026): money you lend leaves your
 * pocket, money paid back (or borrowed) comes in. Loans are never expenses.
 */
export const netOf = (t: Totals) => t.income - t.expense - t.lent + t.gotBack;

export type PeriodSummary = Totals & { carriedOver: number; balance: number };

export function periodSummary(currency: string, range: DayRange): PeriodSummary {
  const inPeriod = totals(
    currency,
    between(entries.epochDay, range.start, range.end),
    between(loanEntries.epochDay, range.start, range.end),
  );
  const before = totals(
    currency,
    lt(entries.epochDay, range.start) as ReturnType<typeof between>,
    lt(loanEntries.epochDay, range.start) as ReturnType<typeof between>,
  );
  const carriedOver = netOf(before);
  return { ...inPeriod, carriedOver, balance: carriedOver + netOf(inPeriod) };
}

/** Entries of one type (and optionally one category) in a period, for one currency. */
function typeFilter(type: 'EXPENSE' | 'INCOME', currency: string, range: DayRange, categoryId?: number) {
  return and(
    eq(entries.currency, currency),
    between(entries.epochDay, range.start, range.end),
    eq(categories.type, type),
    categoryId === undefined ? undefined : eq(entries.categoryId, categoryId),
  );
}

/** Total per day (days with nothing are left out), for the Statistics bars. */
export function dailyTotals(
  type: 'EXPENSE' | 'INCOME',
  currency: string,
  range: DayRange,
  categoryId?: number,
): Map<number, number> {
  const rows = db
    .select({ day: entries.epochDay, total: sumAmount })
    .from(entries)
    .innerJoin(categories, eq(entries.categoryId, categories.id))
    .where(typeFilter(type, currency, range, categoryId))
    .groupBy(entries.epochDay)
    .all();
  return new Map(rows.map((r) => [r.day, r.total]));
}

/** One total and how many entries make it up. */
export function typeTotal(type: 'EXPENSE' | 'INCOME', currency: string, range: DayRange, categoryId?: number) {
  const row = db
    .select({ total: sumAmount, n: count() })
    .from(entries)
    .innerJoin(categories, eq(entries.categoryId, categories.id))
    .where(typeFilter(type, currency, range, categoryId))
    .get();
  return { total: row?.total ?? 0, count: row?.n ?? 0 };
}

/** Every entry of a category in a period, newest first (for the category detail screen). */
export function categoryEntries(categoryId: number, currency: string, range: DayRange, limit = 500) {
  return db
    .select({ id: entries.id, amount: entries.amount, epochDay: entries.epochDay, note: entries.note })
    .from(entries)
    .where(
      and(eq(entries.categoryId, categoryId), eq(entries.currency, currency), between(entries.epochDay, range.start, range.end)),
    )
    .orderBy(desc(entries.epochDay), desc(entries.createdAt))
    .limit(limit)
    .all();
}

/** Recent entries in a period, newest first, with their category. */
/** How many days the Home "Recent" list covers. */
export const RECENT_DAYS = 7;

/** Every entry of the RECENT_DAYS days ending on `end`, newest first, with its category. */
export function recentEntries(currency: string, end: number, days = RECENT_DAYS) {
  return db
    .select({
      id: entries.id,
      amount: entries.amount,
      epochDay: entries.epochDay,
      note: entries.note,
      categoryName: categories.name,
      type: categories.type,
      icon: categories.icon,
      isEmoji: categories.isEmoji,
      color: categories.color,
    })
    .from(entries)
    .innerJoin(categories, eq(entries.categoryId, categories.id))
    .where(and(eq(entries.currency, currency), between(entries.epochDay, end - days + 1, end)))
    .orderBy(desc(entries.epochDay), desc(entries.createdAt))
    .all();
}

/**
 * The balance at the end of each day from `start` to `end`: everything before
 * `start` (loans included, like the Home balance) plus each day's net, added up
 * day by day. Days with no money movement are left out of the map.
 */
export function closingBalances(currency: string, range: DayRange): Map<number, number> {
  let running = netOf(
    totals(
      currency,
      lt(entries.epochDay, range.start) as ReturnType<typeof between>,
      lt(loanEntries.epochDay, range.start) as ReturnType<typeof between>,
    ),
  );
  const net = new Map<number, number>();
  const add = (day: number, amount: number) => net.set(day, (net.get(day) ?? 0) + amount);
  db.select({
    day: entries.epochDay,
    total:
      sql<number>`coalesce(sum(case when ${categories.type} = 'INCOME' then ${entries.amount} else -${entries.amount} end), 0)`.mapWith(
        Number,
      ),
  })
    .from(entries)
    .innerJoin(categories, eq(entries.categoryId, categories.id))
    .where(and(eq(entries.currency, currency), between(entries.epochDay, range.start, range.end)))
    .groupBy(entries.epochDay)
    .all()
    .forEach((r) => add(r.day, r.total));
  db.select({
    day: loanEntries.epochDay,
    total:
      sql<number>`coalesce(sum(case when ${loanEntries.dir} = 'GOT' then ${loanEntries.amount} else -${loanEntries.amount} end), 0)`.mapWith(
        Number,
      ),
  })
    .from(loanEntries)
    .where(and(eq(loanEntries.currency, currency), between(loanEntries.epochDay, range.start, range.end)))
    .groupBy(loanEntries.epochDay)
    .all()
    .forEach((r) => add(r.day, r.total));

  const out = new Map<number, number>();
  for (const day of [...net.keys()].sort((a, b) => a - b)) out.set(day, (running += net.get(day)!));
  return out;
}

export type DayStats = {
  expense: number;
  income: number;
  /** Entries made on the day. */
  count: number;
  /** Average spent per day over the 7 days before it (0 when nothing was spent). */
  weekAverage: number;
};

/** One day's totals and the week before it, in a single pass over 8 days of entries. */
export function dayStats(currency: string, day: number): DayStats {
  const onDay = sql`${entries.epochDay} = ${day}`;
  const isExpense = sql`${categories.type} = 'EXPENSE'`;
  const sumIf = (cond: ReturnType<typeof sql>) =>
    sql<number>`coalesce(sum(case when ${cond} then ${entries.amount} end), 0)`.mapWith(Number);
  const row = db
    .select({
      expense: sumIf(sql`${onDay} and ${isExpense}`),
      income: sumIf(sql`${onDay} and ${categories.type} = 'INCOME'`),
      count: sql<number>`count(case when ${onDay} then 1 end)`.mapWith(Number),
      before: sumIf(sql`${entries.epochDay} < ${day} and ${isExpense}`),
    })
    .from(entries)
    .innerJoin(categories, eq(entries.categoryId, categories.id))
    .where(and(eq(entries.currency, currency), between(entries.epochDay, day - 7, day)))
    .get();
  return {
    expense: row?.expense ?? 0,
    income: row?.income ?? 0,
    count: row?.count ?? 0,
    weekAverage: Math.round((row?.before ?? 0) / 7),
  };
}

/** Each person's balance (all time). Positive: they owe you. Negative: you owe them. Settled people are left out. */
export function loanBalances(currency: string) {
  const balance =
    sql<number>`coalesce(sum(case when ${loanEntries.dir} = 'GAVE' then ${loanEntries.amount} else -${loanEntries.amount} end), 0)`.mapWith(
      Number,
    );
  return db
    .select({ personId: people.id, name: people.name, balance })
    .from(loanEntries)
    .innerJoin(people, eq(loanEntries.personId, people.id))
    .where(eq(loanEntries.currency, currency))
    .groupBy(people.id)
    .having(sql`${balance} <> 0`)
    .orderBy(desc(sql`abs(${balance})`))
    .all();
}

/** Currencies that have any data, main currency first. */
export function currenciesInUse(main: string): string[] {
  const rows = db.all<{ currency: string }>(sql`SELECT currency FROM ${entries} UNION SELECT currency FROM ${loanEntries}`);
  const list = rows.map((r) => r.currency).filter((c) => c !== main);
  return [main, ...list.sort()];
}

export function activeCategories(type: 'EXPENSE' | 'INCOME') {
  return db
    .select()
    .from(categories)
    .where(and(eq(categories.type, type), isNull(categories.archivedAt)))
    .orderBy(asc(categories.position), asc(categories.id))
    .all();
}

/** True once there is any entry or loan, in any currency. */
export function hasAnyData(): boolean {
  return (
    (db.select({ n: count() }).from(entries).get()?.n ?? 0) > 0 || (db.select({ n: count() }).from(loanEntries).get()?.n ?? 0) > 0
  );
}

export function entryCount(): number {
  return db.select({ n: count() }).from(entries).get()?.n ?? 0;
}

export function getCategory(id: number) {
  return db.select().from(categories).where(eq(categories.id, id)).get();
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
    for (let i = 0; i < rows.length; i += 500)
      tx.insert(entries)
        .values(rows.slice(i, i + 500))
        .run();
  });
  return n;
}

export function deleteTestEntries(): void {
  db.delete(entries).where(like(entries.note, TEST_NOTE)).run();
}
