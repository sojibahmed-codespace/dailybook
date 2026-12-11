import type { Category, Entry, LoanEntry, Person } from '@/db/schema';
import type { ThemeMode } from '@/storage/settings';

import { parseCoinPieBackup } from './coinpie';

/**
 * Daybook's own backup file: every row of every table, with ids, so a
 * restore gives back exactly the same data. Plain JSON, one file.
 */

export const BACKUP_FORMAT = 1;

export type BackupSettings = { mainCurrency?: string; themeMode?: ThemeMode; textScale?: number };

export type BackupData = {
  categories: Category[];
  entries: Entry[];
  people: Person[];
  loanEntries: LoanEntry[];
};

export type DaybookBackup = BackupData & {
  app: 'Daybook';
  format: number;
  /** ms since epoch */
  exportedAt: number;
  settings: BackupSettings;
};

export const TEXT_SCALES = [0.9, 1, 1.15, 1.3] as const;
const THEME_MODES: ThemeMode[] = ['system', 'light', 'dark'];

export function serializeBackup(b: DaybookBackup): string {
  return JSON.stringify(b);
}

/** "daybook-backup-2026-12-10-1542.json", in local time. */
export function backupFileName(at: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `daybook-backup-${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}.json`;
}

/**
 * A readable name for a folder picked on Android, from its content:// URI:
 * ".../tree/primary%3ADownload%2FDaybook" -> "Download/Daybook".
 */
export function folderLabel(uri: string): string {
  const tree = uri.split('/tree/')[1];
  if (!tree) return 'the folder you picked';
  let path = tree.split('/document/')[0] ?? '';
  try {
    path = decodeURIComponent(path);
  } catch {
    return 'the folder you picked';
  }
  const [volume, rest] = path.includes(':') ? [path.slice(0, path.indexOf(':')), path.slice(path.indexOf(':') + 1)] : ['', path];
  if (rest) return rest;
  return volume === 'primary' || volume === '' ? 'Phone storage' : volume;
}

export type BackupSummary = {
  entries: number;
  categories: number;
  people: number;
  loans: number;
  firstDay: number | null;
  lastDay: number | null;
  currencies: string[];
};

export function summarizeBackup(b: BackupData): BackupSummary {
  let firstDay: number | null = null;
  let lastDay: number | null = null;
  const currencies = new Set<string>();
  for (const r of [...b.entries, ...b.loanEntries]) {
    if (firstDay === null || r.epochDay < firstDay) firstDay = r.epochDay;
    if (lastDay === null || r.epochDay > lastDay) lastDay = r.epochDay;
    currencies.add(r.currency);
  }
  return {
    entries: b.entries.length,
    categories: b.categories.filter((c) => c.archivedAt === null).length,
    people: b.people.length,
    loans: b.loanEntries.length,
    firstDay,
    lastDay,
    currencies: [...currencies].sort(),
  };
}

export type ParseResult =
  | { ok: true; backup: DaybookBackup }
  /** coinPie: the file is a CoinPie backup, which has its own import screen. */
  | { ok: false; error: string; coinPie?: boolean };

class Invalid extends Error {}

type Obj = Record<string, unknown>;

function field(where: string) {
  const fail = (key: string, what: string): never => {
    throw new Invalid(`${where}: ${key} ${what}.`);
  };
  return {
    int(o: Obj, key: string): number {
      const v = o[key];
      if (typeof v !== 'number' || !Number.isSafeInteger(v)) fail(key, 'is not a whole number');
      return v as number;
    },
    optInt(o: Obj, key: string): number | null {
      const v = o[key];
      if (v === null || v === undefined) return null;
      if (typeof v !== 'number' || !Number.isSafeInteger(v)) fail(key, 'is not a whole number');
      return v as number;
    },
    str(o: Obj, key: string, max = 500): string {
      const v = o[key];
      if (typeof v !== 'string' || v.length === 0 || v.length > max) fail(key, 'is missing');
      return v as string;
    },
    optStr(o: Obj, key: string, max = 5000): string | null {
      const v = o[key];
      if (v === null || v === undefined) return null;
      if (typeof v !== 'string' || v.length > max) fail(key, 'is not text');
      return v as string;
    },
    oneOf<T extends string>(o: Obj, key: string, options: readonly T[]): T {
      const v = o[key];
      if (!options.includes(v as T)) fail(key, `should be ${options.join(' or ')}`);
      return v as T;
    },
    bool(o: Obj, key: string): boolean {
      const v = o[key];
      if (typeof v !== 'boolean') fail(key, 'should be true or false');
      return v as boolean;
    },
  };
}

function rows<T>(root: Obj, key: string, label: string, read: (o: Obj, f: ReturnType<typeof field>) => T & { id: number }): T[] {
  const list = root[key];
  if (!Array.isArray(list)) throw new Invalid(`The file has no ${key} list.`);
  const ids = new Set<number>();
  return list.map((raw, i) => {
    const where = `${label} ${i + 1}`;
    if (typeof raw !== 'object' || raw === null) throw new Invalid(`${where} is not a record.`);
    const row = read(raw as Obj, field(where));
    if (row.id <= 0) throw new Invalid(`${where}: id should be above 0.`);
    if (ids.has(row.id)) throw new Invalid(`${where}: id ${row.id} is used twice.`);
    ids.add(row.id);
    return row;
  });
}

const CURRENCY_MAX = 8;
const DAY_MIN = -100_000; // epoch days: about 1696 to 2243
const DAY_MAX = 100_000;

function day(f: ReturnType<typeof field>, o: Obj): number {
  const d = f.int(o, 'epochDay');
  if (d < DAY_MIN || d > DAY_MAX) throw new Invalid('A date is out of range.');
  return d;
}

function amount(f: ReturnType<typeof field>, o: Obj): number {
  const a = f.int(o, 'amount');
  if (a <= 0) throw new Invalid('An amount is zero or below.');
  return a;
}

/** Checks every row, so a restore never stops half way on bad data. */
export function parseDaybookBackup(text: string): ParseResult {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return { ok: false, error: "This file isn't a Daybook backup (it isn't JSON)." };
  }
  if (typeof root !== 'object' || root === null || Array.isArray(root)) {
    return { ok: false, error: "This file isn't a Daybook backup." };
  }
  const o = root as Obj;
  if (o.app !== 'Daybook') {
    if (parseCoinPieBackup(text).ok) {
      return { ok: false, coinPie: true, error: 'This is a CoinPie backup. Use Import CoinPie backup to bring it in.' };
    }
    return { ok: false, error: "This file isn't a Daybook backup." };
  }
  if (typeof o.format !== 'number' || o.format > BACKUP_FORMAT) {
    return { ok: false, error: 'This backup was made by a newer version of Daybook. Update the app, then try again.' };
  }

  try {
    const categories = rows<Category>(o, 'categories', 'Category', (r, f) => ({
      id: f.int(r, 'id'),
      name: f.str(r, 'name', 200),
      type: f.oneOf(r, 'type', ['EXPENSE', 'INCOME'] as const),
      icon: f.str(r, 'icon', 100),
      isEmoji: f.bool(r, 'isEmoji'),
      color: f.str(r, 'color', 20),
      position: f.int(r, 'position'),
      archivedAt: f.optInt(r, 'archivedAt'),
      createdAt: f.int(r, 'createdAt'),
    }));
    const entries = rows<Entry>(o, 'entries', 'Entry', (r, f) => ({
      id: f.int(r, 'id'),
      amount: amount(f, r),
      currency: f.str(r, 'currency', CURRENCY_MAX),
      categoryId: f.int(r, 'categoryId'),
      epochDay: day(f, r),
      note: f.optStr(r, 'note'),
      createdAt: f.int(r, 'createdAt'),
      updatedAt: f.int(r, 'updatedAt'),
    }));
    const people = rows<Person>(o, 'people', 'Person', (r, f) => ({
      id: f.int(r, 'id'),
      name: f.str(r, 'name', 200),
      phone: f.optStr(r, 'phone', 100),
      createdAt: f.int(r, 'createdAt'),
    }));
    const loanEntries = rows<LoanEntry>(o, 'loanEntries', 'Loan record', (r, f) => ({
      id: f.int(r, 'id'),
      personId: f.int(r, 'personId'),
      dir: f.oneOf(r, 'dir', ['GAVE', 'GOT'] as const),
      amount: amount(f, r),
      currency: f.str(r, 'currency', CURRENCY_MAX),
      epochDay: day(f, r),
      note: f.optStr(r, 'note'),
      createdAt: f.int(r, 'createdAt'),
    }));

    // References and the one-active-name-per-type rule, checked here so the
    // database never rejects a restore half way.
    const catIds = new Set(categories.map((c) => c.id));
    const badEntry = entries.find((e) => !catIds.has(e.categoryId));
    if (badEntry) throw new Invalid(`An entry points to category ${badEntry.categoryId}, which isn't in the file.`);
    const personIds = new Set(people.map((p) => p.id));
    const badLoan = loanEntries.find((l) => !personIds.has(l.personId));
    if (badLoan) throw new Invalid(`A loan record points to person ${badLoan.personId}, who isn't in the file.`);
    const active = new Set<string>();
    for (const c of categories) {
      if (c.archivedAt !== null) continue;
      const k = `${c.type}:${c.name}`;
      if (active.has(k)) throw new Invalid(`Two categories are both called "${c.name}".`);
      active.add(k);
    }

    const exportedAt = typeof o.exportedAt === 'number' && Number.isFinite(o.exportedAt) ? o.exportedAt : 0;
    return {
      ok: true,
      backup: { app: 'Daybook', format: BACKUP_FORMAT, exportedAt, settings: readSettings(o.settings), categories, entries, people, loanEntries },
    };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, error: `This backup is damaged and can't be restored. ${e.message}` };
    throw e;
  }
}

/** Unknown or odd settings are dropped, not fatal: the data matters more. */
function readSettings(raw: unknown): BackupSettings {
  if (typeof raw !== 'object' || raw === null) return {};
  const s = raw as Obj;
  const out: BackupSettings = {};
  if (typeof s.mainCurrency === 'string' && s.mainCurrency.length > 0 && s.mainCurrency.length <= CURRENCY_MAX) out.mainCurrency = s.mainCurrency;
  if (THEME_MODES.includes(s.themeMode as ThemeMode)) out.themeMode = s.themeMode as ThemeMode;
  if (TEXT_SCALES.includes(s.textScale as (typeof TEXT_SCALES)[number])) out.textScale = s.textScale as number;
  return out;
}
