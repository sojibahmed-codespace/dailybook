import { describe, expect, it } from 'vitest';

import { parseDaybookBackup, serializeBackup } from '@/lib/backup';
import { buildImportRows } from '@/lib/coinpie';
import { sampleBackup } from '@/lib/testing/sampleBackup';

import { createBackup, readBackupData, readLastBackup, recordBackup, restoreBackup, wipeAllData } from './backup';
import { importRows } from './importBackup';
import { createTestDatabase } from './testing/nodeSqlite';

type T = ReturnType<typeof createTestDatabase>;

const TABLES = ['categories', 'entries', 'people', 'loan_entries'] as const;

/** Every row of every table exactly as SQLite stores it. */
function dump(t: T) {
  return Object.fromEntries(TABLES.map((name) => [name, t.raw.prepare(`SELECT * FROM ${name} ORDER BY id`).all()]));
}

/** Varied data: imported rows plus the things the app itself creates. */
function fillWithData(t: T) {
  importRows(t.executor, buildImportRows(sampleBackup(), { mergeSameNamePeople: true, keepLoanCategoryEntries: true, currency: 'BDT' }), 'replace', 1);
  t.raw.exec(`
    UPDATE categories SET archived_at = 1700000000000 WHERE name = 'Mystery';
    INSERT INTO categories (name, type, icon, is_emoji, color, position, created_at) VALUES ('Mystery', 'EXPENSE', '🎁', 1, '#9B5DE5', 9, 5);
    INSERT INTO entries (amount, currency, category_id, epoch_day, note, created_at, updated_at)
      VALUES (12345, 'USD', 1, 20800, 'Taxi — "airport" ✈️ ৳', 200, 300);
    INSERT INTO entries (amount, currency, category_id, epoch_day, note, created_at, updated_at)
      VALUES (7, 'JPY', 1, -3, NULL, 201, 201);
    INSERT INTO people (name, phone, created_at) VALUES ('Tania', '+880 1711-000000', 40);
    INSERT INTO loan_entries (person_id, dir, amount, currency, epoch_day, note, created_at)
      VALUES ((SELECT id FROM people WHERE name = 'Tania'), 'GOT', 99, 'EUR', 20801, 'Settled up', 41);
    DELETE FROM entries WHERE id = 2;
  `);
}

describe('backup and restore', () => {
  it('export -> wipe -> restore gives identical data', () => {
    const t = createTestDatabase();
    fillWithData(t);
    const before = dump(t);

    const text = serializeBackup(createBackup(t.executor, { mainCurrency: 'BDT', themeMode: 'dark', textScale: 1.15 }, 1234));
    wipeAllData(t.executor);
    expect(dump(t)).toEqual({ categories: [], entries: [], people: [], loan_entries: [] });

    const parsed = parseDaybookBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    restoreBackup(t.executor, parsed.backup);

    expect(dump(t)).toEqual(before);
    expect(parsed.backup.settings).toEqual({ mainCurrency: 'BDT', themeMode: 'dark', textScale: 1.15 });
    expect(parsed.backup.exportedAt).toBe(1234);
  });

  it('restores into a fresh database (a new phone) with the same ids', () => {
    const a = createTestDatabase();
    fillWithData(a);
    const text = serializeBackup(createBackup(a.executor, {}));

    const b = createTestDatabase();
    b.raw.exec("INSERT INTO categories (name, type, icon, color, position, created_at) VALUES ('Food', 'EXPENSE', 'x', '#000000', 1, 1)");
    const parsed = parseDaybookBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    restoreBackup(b.executor, parsed.backup);
    expect(dump(b)).toEqual(dump(a));
    expect(readBackupData(b.executor)).toEqual(readBackupData(a.executor));
  });

  it('new rows after a restore get fresh ids', () => {
    const t = createTestDatabase();
    fillWithData(t);
    const backup = createBackup(t.executor, {});
    wipeAllData(t.executor);
    restoreBackup(t.executor, backup);
    const maxId = Math.max(...backup.entries.map((e) => e.id));
    t.raw.exec("INSERT INTO entries (amount, currency, category_id, epoch_day, created_at, updated_at) VALUES (1, 'BDT', 1, 1, 1, 1)");
    const last = t.raw.prepare('SELECT MAX(id) AS id FROM entries').get() as { id: number };
    expect(last.id).toBeGreaterThan(maxId);
  });

  it('a failed restore changes nothing', () => {
    const t = createTestDatabase();
    fillWithData(t);
    const before = dump(t);
    const broken = createBackup(t.executor, {});
    broken.entries.push({ ...broken.entries[0]!, id: 999, categoryId: 4242 }); // no such category
    expect(() => restoreBackup(t.executor, broken)).toThrow();
    expect(dump(t)).toEqual(before);
  });

  it('remembers the last backup', () => {
    const t = createTestDatabase();
    expect(readLastBackup(t.executor)).toBeNull();
    recordBackup(t.executor, { at: 5, fileName: 'a.json', folder: 'Download', entries: 3 });
    recordBackup(t.executor, { at: 6, fileName: 'b.json', folder: 'Download', entries: 4 });
    expect(readLastBackup(t.executor)).toEqual({ at: 6, fileName: 'b.json', folder: 'Download', entries: 4 });
  });
});
