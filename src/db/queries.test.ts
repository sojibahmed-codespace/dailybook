import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { monthRange, toEpochDay } from '@/lib/date';

import * as schema from './schema';

// Run the app's real queries against Node's built-in SQLite, using the
// same migration file the app ships.
const raw = new DatabaseSync(':memory:');
const proxy = drizzle(
  async (sql, params, method) => {
    const stmt = raw.prepare(sql);
    if (method === 'run') {
      stmt.run(...(params as never[]));
      return { rows: [] };
    }
    stmt.setReturnArrays(true);
    const rows = stmt.all(...(params as never[])) as unknown as unknown[][];
    return { rows: method === 'get' ? (rows[0] ?? []) : rows } as never;
  },
  { schema },
);

vi.mock('./client', () => ({ db: proxy }));
const { totalsByCategory, activeCategories } = await import('./queries');

beforeAll(() => {
  const migration = readFileSync(path.join(__dirname, '../../drizzle/0000_init.sql'), 'utf8');
  for (const stmt of migration.split('--> statement-breakpoint')) raw.exec(stmt);
  const now = Date.now();
  raw.exec(`
    INSERT INTO categories (id, name, type, icon, color, position, created_at) VALUES
      (1, 'Food', 'EXPENSE', 'silverware-fork-knife', '#FF5A1F', 1, ${now}),
      (2, 'Transport', 'EXPENSE', 'bus', '#2F80ED', 2, ${now}),
      (3, 'Old', 'EXPENSE', 'bus', '#000000', 3, ${now}),
      (11, 'Salary', 'INCOME', 'cash', '#1FA37A', 1, ${now});
    UPDATE categories SET archived_at = ${now} WHERE id = 3;
  `);
  const ins = raw.prepare(
    'INSERT INTO entries (amount, currency, category_id, epoch_day, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const d = (day: number) => toEpochDay(2026, 12, day);
  ins.run(47000, 'BDT', 1, d(8), now, now);
  ins.run(11000, 'BDT', 2, d(7), now, now);
  ins.run(5000, 'BDT', 1, d(1), now, now);
  ins.run(2000, 'BDT', 3, d(2), now, now); // archived category still counts
  ins.run(999, 'USD', 1, d(8), now, now); // other currency: excluded
  ins.run(7000, 'BDT', 1, toEpochDay(2026, 11, 30), now, now); // previous month: excluded
  ins.run(2200000, 'BDT', 11, d(8), now, now); // income: excluded from expenses
});

describe('totalsByCategory', () => {
  it('sums one month, one currency, one type, biggest first', async () => {
    const rows = await totalsByCategory('EXPENSE', 'BDT', monthRange(2026, 12));
    expect(rows.map((r) => [r.name, r.total])).toEqual([
      ['Food', 52000],
      ['Transport', 11000],
      ['Old', 2000],
    ]);
    expect(typeof rows[0]!.total).toBe('number');
    expect(rows[0]!.isEmoji).toBe(false);
  });
  it('keeps currencies separate', async () => {
    const rows = await totalsByCategory('EXPENSE', 'USD', monthRange(2026, 12));
    expect(rows.map((r) => r.total)).toEqual([999]);
  });
  it('handles income', async () => {
    const rows = await totalsByCategory('INCOME', 'BDT', monthRange(2026, 12));
    expect(rows.map((r) => [r.name, r.total])).toEqual([['Salary', 2200000]]);
  });
});

describe('activeCategories', () => {
  it('hides archived categories and keeps order', async () => {
    const rows = await activeCategories('EXPENSE');
    expect(rows.map((r) => r.name)).toEqual(['Food', 'Transport']);
  });
  it('blocks duplicate active names but allows reusing an archived name', () => {
    const now = Date.now();
    expect(() =>
      raw.exec(`INSERT INTO categories (name, type, icon, color, position, created_at) VALUES ('Food','EXPENSE','x','#000000',9,${now})`),
    ).toThrow(/UNIQUE/);
    raw.exec(`INSERT INTO categories (name, type, icon, color, position, created_at) VALUES ('Old','EXPENSE','x','#000000',9,${now})`);
  });
});
