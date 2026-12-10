import type { ImportRows } from '@/lib/coinpie';

import type { SqlExecutor } from './executor';

export type ImportMode = 'replace' | 'merge';

export type ImportResult = {
  categoriesAdded: number;
  categoriesMatched: number;
  entriesAdded: number;
  peopleAdded: number;
  loansAdded: number;
  /** Rows already in the database (same amount, day and creation time), skipped in merge mode. */
  duplicatesSkipped: number;
};

/**
 * Writes prepared backup rows in one transaction.
 *
 * replace: deletes all entries, categories, people and loans first.
 * merge:   keeps existing data; reuses categories with the same type and name,
 *          people with the same name, and skips rows already imported, so
 *          importing the same backup twice adds nothing.
 */
export function importRows(sql: SqlExecutor, rows: ImportRows, mode: ImportMode, now: number = Date.now()): ImportResult {
  const result: ImportResult = {
    categoriesAdded: 0,
    categoriesMatched: 0,
    entriesAdded: 0,
    peopleAdded: 0,
    loansAdded: 0,
    duplicatesSkipped: 0,
  };

  sql.transaction(() => {
    if (mode === 'replace') {
      // "WHERE 1" makes SQLite report every deleted row, so open screens refresh.
      sql.run('DELETE FROM loan_entries WHERE 1');
      sql.run('DELETE FROM entries WHERE 1');
      sql.run('DELETE FROM people WHERE 1');
      sql.run('DELETE FROM categories WHERE 1');
    }

    // Categories: match active ones by type + name (case-insensitive).
    const existingCats = sql.all<{ id: number; type: string; name: string }>(
      'SELECT id, type, name FROM categories WHERE archived_at IS NULL',
    );
    const catByName = new Map(existingCats.map((c) => [`${c.type}:${c.name.toLocaleLowerCase()}`, c.id]));
    const maxPos = new Map(
      sql
        .all<{ type: string; pos: number }>('SELECT type, MAX(position) AS pos FROM categories GROUP BY type')
        .map((r) => [r.type, r.pos]),
    );
    const catId = new Map<number, number>();
    for (const c of [...rows.categories].sort((a, b) => a.position - b.position)) {
      const k = `${c.type}:${c.name.toLocaleLowerCase()}`;
      const found = catByName.get(k);
      if (found !== undefined) {
        catId.set(c.key, found);
        result.categoriesMatched++;
        continue;
      }
      const position = (maxPos.get(c.type) ?? 0) + 1;
      maxPos.set(c.type, position);
      const { lastInsertRowId } = sql.run(
        'INSERT INTO categories (name, type, icon, is_emoji, color, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [c.name, c.type, c.icon, c.isEmoji ? 1 : 0, c.color, position, now],
      );
      catId.set(c.key, lastInsertRowId);
      catByName.set(k, lastInsertRowId);
      result.categoriesAdded++;
    }

    // Entries, skipping ones that are already there.
    const entryKey = (amount: number, day: number, createdAt: number) => `${amount}:${day}:${createdAt}`;
    const existingEntries = new Set(
      sql
        .all<{ amount: number; epoch_day: number; created_at: number }>('SELECT amount, epoch_day, created_at FROM entries')
        .map((e) => entryKey(e.amount, e.epoch_day, e.created_at)),
    );
    for (const e of rows.entries) {
      const k = entryKey(e.amount, e.epochDay, e.createdAt);
      if (existingEntries.has(k)) {
        result.duplicatesSkipped++;
        continue;
      }
      existingEntries.add(k);
      sql.run(
        'INSERT INTO entries (amount, currency, category_id, epoch_day, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [e.amount, e.currency, catId.get(e.categoryKey)!, e.epochDay, e.note, e.createdAt, e.createdAt],
      );
      result.entriesAdded++;
    }

    // People: reuse an existing person with the same name when the rows were merged by name.
    const existingPeople = new Map(
      sql.all<{ id: number; name: string }>('SELECT id, name FROM people').map((p) => [p.name.trim().toLocaleLowerCase(), p.id]),
    );
    const personId = new Map<string, number>();
    for (const p of rows.people) {
      const reuse = p.key.startsWith('name:') ? existingPeople.get(p.name.toLocaleLowerCase()) : undefined;
      if (reuse !== undefined) {
        personId.set(p.key, reuse);
        continue;
      }
      const { lastInsertRowId } = sql.run('INSERT INTO people (name, phone, created_at) VALUES (?, ?, ?)', [
        p.name,
        p.phone,
        p.createdAt,
      ]);
      personId.set(p.key, lastInsertRowId);
      result.peopleAdded++;
    }

    const loanKey = (person: number, amount: number, createdAt: number) => `${person}:${amount}:${createdAt}`;
    const existingLoans = new Set(
      sql
        .all<{ person_id: number; amount: number; created_at: number }>('SELECT person_id, amount, created_at FROM loan_entries')
        .map((l) => loanKey(l.person_id, l.amount, l.created_at)),
    );
    for (const l of rows.loans) {
      const pid = personId.get(l.personKey)!;
      const k = loanKey(pid, l.amount, l.createdAt);
      if (existingLoans.has(k)) {
        result.duplicatesSkipped++;
        continue;
      }
      existingLoans.add(k);
      sql.run(
        'INSERT INTO loan_entries (person_id, dir, amount, currency, epoch_day, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [pid, l.dir, l.amount, l.currency, l.epochDay, l.note, l.createdAt],
      );
      result.loansAdded++;
    }

    sql.run("INSERT INTO meta (key, value) VALUES ('last_import', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [
      JSON.stringify({ at: now, mode, ...result }),
    ]);
  });

  return result;
}
