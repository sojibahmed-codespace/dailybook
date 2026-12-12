import { and, asc, desc, eq, isNull, max, sql } from 'drizzle-orm';

import { nameKey } from '@/lib/categoryIcons';

import { db } from './client';
import { accountBalance } from './queries';
import {
  type Account,
  type AccountKind,
  accounts,
  type Adjustment,
  adjustments,
  CASH_ACCOUNT_ID,
  categories,
  type Entry,
  entries,
  loanEntries,
  type Transfer,
  transfers,
} from './schema';

/**
 * Accounts: where money sits (Cash, bKash, Bank…). Balances are never
 * stored; see accountBalances(). Moving your own money between accounts is a
 * transfer (not income or expense); "Set balance" saves a correction.
 */

/** A problem the user can fix (shown as-is). */
export class AccountError extends Error {}

/** db itself, or the handle inside db.transaction(). */
type Q = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export type AccountInput = { name: string; kind: AccountKind; icon: string; color: string };

const NAME_MAX = 40;

function cleanAccount(input: AccountInput): AccountInput {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name === '') throw new AccountError('Give the account a name.');
  if (name.length > NAME_MAX) throw new AccountError(`Keep the name under ${NAME_MAX} letters.`);
  return { ...input, name };
}

function assertNameFree(q: Q, name: string, exceptId?: number) {
  const clash = q
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .where(and(isNull(accounts.archivedAt), sql`lower(trim(${accounts.name})) = ${nameKey(name)}`))
    .all()
    .find((a) => a.id !== exceptId);
  if (clash) throw new AccountError(`You already have an account called "${clash.name}".`);
}

function getAccount(q: Q, id: number): Account | undefined {
  return q.select().from(accounts).where(eq(accounts.id, id)).get();
}

export function findAccount(id: number): Account | undefined {
  return getAccount(db, id);
}

export function createAccount(input: AccountInput, now: number = Date.now()): number {
  const a = cleanAccount(input);
  return db.transaction((tx) => {
    assertNameFree(tx, a.name);
    const position = (tx.select({ p: max(accounts.position) }).from(accounts).where(isNull(accounts.archivedAt)).get()?.p ?? 0) + 1;
    return tx
      .insert(accounts)
      .values({ ...a, position, createdAt: now })
      .returning({ id: accounts.id })
      .get().id;
  });
}

/** Name, kind, icon and colour can change; records keep pointing at the account. */
export function updateAccount(id: number, input: AccountInput): void {
  const a = cleanAccount(input);
  db.transaction((tx) => {
    const current = getAccount(tx, id);
    if (!current) throw new AccountError('This account no longer exists.');
    if (current.archivedAt === null && nameKey(a.name) !== nameKey(current.name)) assertNameFree(tx, a.name, id);
    tx.update(accounts).set(a).where(eq(accounts.id, id)).run();
  });
}

/** Hides an account from pickers. Its records keep it, so history still shows its name. Cash stays. */
export function archiveAccount(id: number, now: number = Date.now()): void {
  if (id === CASH_ACCOUNT_ID) throw new AccountError('Cash is always there. You can rename it, but not remove it.');
  db.update(accounts)
    .set({ archivedAt: now })
    .where(and(eq(accounts.id, id), isNull(accounts.archivedAt)))
    .run();
}

/** Brings an archived account back, at the end of the list. */
export function restoreAccount(id: number): void {
  db.transaction((tx) => {
    const current = getAccount(tx, id);
    if (!current || current.archivedAt === null) return;
    assertNameFree(tx, current.name);
    const position = (tx.select({ p: max(accounts.position) }).from(accounts).where(isNull(accounts.archivedAt)).get()?.p ?? 0) + 1;
    tx.update(accounts).set({ archivedAt: null, position }).where(eq(accounts.id, id)).run();
  });
}

/** Saves the order the user dragged the accounts into. */
export function reorderAccounts(orderedIds: number[]): void {
  db.transaction((tx) => {
    orderedIds.forEach((id, i) => tx.update(accounts).set({ position: i + 1 }).where(eq(accounts.id, id)).run());
  });
}

/** How many records use an account (entries, loans, transfers, corrections). */
export function recordCountFor(id: number): number {
  const row = db.all<{ n: number }>(sql`
    SELECT (SELECT count(*) FROM entries WHERE account_id = ${id})
         + (SELECT count(*) FROM loan_entries WHERE account_id = ${id})
         + (SELECT count(*) FROM transfers WHERE from_account_id = ${id} OR to_account_id = ${id})
         + (SELECT count(*) FROM adjustments WHERE account_id = ${id}) AS n`)[0];
  return row?.n ?? 0;
}

/** Deletes an unused account for good (used ones are archived instead). Returns it, so Undo can put it back. */
export function deleteAccount(id: number): Account | undefined {
  if (id === CASH_ACCOUNT_ID) throw new AccountError('Cash is always there. You can rename it, but not remove it.');
  if (recordCountFor(id) > 0) throw new AccountError('This account has records. Archive it instead, so they keep it.');
  return db.delete(accounts).where(eq(accounts.id, id)).returning().get();
}

export function undeleteAccount(row: Account): void {
  db.insert(accounts).values(row).onConflictDoNothing().run();
}

/** Active accounts, for pickers: Cash first unless the user reordered them. */
export function listActiveAccounts(): Account[] {
  return db.select().from(accounts).where(isNull(accounts.archivedAt)).orderBy(asc(accounts.position), asc(accounts.id)).all();
}

/** The accounts a picker shows: the active ones, plus any of `keepIds` that are archived (an old record being edited). */
export function pickerAccounts(...keepIds: (number | undefined)[]): Account[] {
  const list = listActiveAccounts();
  for (const keepId of keepIds) {
    if (keepId === undefined || list.some((a) => a.id === keepId)) continue;
    const kept = getAccount(db, keepId);
    if (kept) list.push(kept);
  }
  return list;
}

/**
 * The account a new record starts on: the one used last for the same kind of
 * record (salary tends to go to the bank, spending to cash), then the one
 * used last for anything, then the first account. Archived accounts are skipped.
 */
export function defaultAccountId(kind: 'EXPENSE' | 'INCOME' | 'LOAN'): number {
  const active = isNull(accounts.archivedAt);
  const fromEntries = (type?: 'EXPENSE' | 'INCOME') =>
    db
      .select({ id: entries.accountId, at: entries.createdAt })
      .from(entries)
      .innerJoin(categories, eq(entries.categoryId, categories.id))
      .innerJoin(accounts, eq(entries.accountId, accounts.id))
      .where(and(active, type ? eq(categories.type, type) : undefined))
      .orderBy(desc(entries.createdAt), desc(entries.id))
      .limit(1)
      .get();
  const fromLoans = () =>
    db
      .select({ id: loanEntries.accountId, at: loanEntries.createdAt })
      .from(loanEntries)
      .innerJoin(accounts, eq(loanEntries.accountId, accounts.id))
      .where(active)
      .orderBy(desc(loanEntries.createdAt), desc(loanEntries.id))
      .limit(1)
      .get();
  const same = kind === 'LOAN' ? fromLoans() : fromEntries(kind);
  if (same) return same.id;
  const [e, l] = [fromEntries(), fromLoans()];
  const latest = e && l ? (l.at > e.at ? l : e) : (e ?? l);
  return latest?.id ?? listActiveAccounts()[0]?.id ?? CASH_ACCOUNT_ID;
}

/** Throws unless the account exists (an archived one is fine: old records can still be edited). */
export function assertAccount(id: number): void {
  if (!getAccount(db, id)) throw new AccountError('Pick an account.');
}

// ─── Transfers ──────────────────────────────────────────────────────────────

export type TransferInput = {
  fromAccountId: number;
  toAccountId: number;
  /** Minor units, > 0. */
  amount: number;
  currency: string;
  epochDay: number;
  note: string | null;
  /** Minor units; 0 = no fee. Saved as an expense from the source account. */
  fee: number;
};

/** Where transfer fees go. Made the first time it's needed. */
export const FEES_CATEGORY = { name: 'Fees & charges', icon: 'percent', isEmoji: false, color: '#7A6FF0' } as const;

function cleanTransfer(q: Q, input: TransferInput): TransferInput {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new AccountError('Type an amount more than zero.');
  if (!Number.isSafeInteger(input.fee) || input.fee < 0) throw new AccountError('The fee can’t be below zero.');
  if (input.fromAccountId === input.toAccountId) throw new AccountError('Pick two different accounts.');
  if (!getAccount(q, input.fromAccountId) || !getAccount(q, input.toAccountId)) throw new AccountError('Pick both accounts.');
  const note = input.note?.trim() ?? '';
  return { ...input, note: note === '' ? null : note };
}

function feesCategoryId(q: Q, now: number): number {
  const found = q
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(eq(categories.type, 'EXPENSE'), isNull(categories.archivedAt), sql`lower(trim(${categories.name})) = ${nameKey(FEES_CATEGORY.name)}`),
    )
    .get();
  if (found) return found.id;
  const position =
    (q
      .select({ p: max(categories.position) })
      .from(categories)
      .where(and(eq(categories.type, 'EXPENSE'), isNull(categories.archivedAt)))
      .get()?.p ?? 0) + 1;
  return q
    .insert(categories)
    .values({ ...FEES_CATEGORY, type: 'EXPENSE', position, createdAt: now })
    .returning({ id: categories.id })
    .get().id;
}

function feeNote(q: Q, t: TransferInput): string {
  const name = (id: number) => getAccount(q, id)?.name ?? '?';
  return `Transfer fee: ${name(t.fromAccountId)} → ${name(t.toAccountId)}`;
}

export function addTransfer(input: TransferInput, now: number = Date.now()): number {
  return db.transaction((tx) => {
    const t = cleanTransfer(tx, input);
    const feeEntryId =
      t.fee > 0
        ? tx
            .insert(entries)
            .values({
              amount: t.fee,
              currency: t.currency,
              categoryId: feesCategoryId(tx, now),
              accountId: t.fromAccountId,
              epochDay: t.epochDay,
              note: feeNote(tx, t),
              createdAt: now,
              updatedAt: now,
            })
            .returning({ id: entries.id })
            .get().id
        : null;
    const { fee: _fee, ...row } = t;
    return tx
      .insert(transfers)
      .values({ ...row, feeEntryId, createdAt: now, updatedAt: now })
      .returning({ id: transfers.id })
      .get().id;
  });
}

/**
 * Where a new transfer starts: `from` if given, otherwise the last transfer's
 * accounts (people repeat the same move, e.g. bKash → Cash), otherwise the
 * second account → the first. Archived accounts are skipped. Null with fewer
 * than two active accounts.
 */
export function defaultTransferPair(from?: number): { from: number; to: number } | null {
  const active = listActiveAccounts();
  if (active.length < 2) return null;
  const isActive = (id: number | undefined): id is number => id !== undefined && active.some((a) => a.id === id);
  const last = db
    .select({ from: transfers.fromAccountId, to: transfers.toAccountId })
    .from(transfers)
    .orderBy(desc(transfers.createdAt), desc(transfers.id))
    .limit(1)
    .get();
  if (isActive(from)) {
    const to = last && last.from === from && isActive(last.to) ? last.to : active.find((a) => a.id !== from)!.id;
    return { from, to };
  }
  if (last && isActive(last.from) && isActive(last.to)) return { from: last.from, to: last.to };
  return { from: active[1]!.id, to: active[0]!.id };
}

export type TransferWithFee = Transfer & { fee: number };

export function getTransfer(id: number): TransferWithFee | undefined {
  const t = db.select().from(transfers).where(eq(transfers.id, id)).get();
  if (!t) return undefined;
  const fee = t.feeEntryId === null ? 0 : (db.select({ amount: entries.amount }).from(entries).where(eq(entries.id, t.feeEntryId)).get()?.amount ?? 0);
  return { ...t, fee };
}

/** Saves an edited transfer; its fee entry follows (made, changed or removed). */
export function updateTransfer(id: number, input: TransferInput, now: number = Date.now()): void {
  db.transaction((tx) => {
    const current = tx.select().from(transfers).where(eq(transfers.id, id)).get();
    if (!current) throw new AccountError('This transfer no longer exists.');
    const t = cleanTransfer(tx, input);
    let feeEntryId = current.feeEntryId;
    if (t.fee > 0) {
      const fee = { amount: t.fee, currency: t.currency, accountId: t.fromAccountId, epochDay: t.epochDay, note: feeNote(tx, t), updatedAt: now };
      if (feeEntryId !== null) tx.update(entries).set(fee).where(eq(entries.id, feeEntryId)).run();
      else
        feeEntryId = tx
          .insert(entries)
          .values({ ...fee, categoryId: feesCategoryId(tx, now), createdAt: now })
          .returning({ id: entries.id })
          .get().id;
    }
    const { fee: _fee, ...row } = t;
    tx.update(transfers)
      .set({ ...row, feeEntryId: t.fee > 0 ? feeEntryId : null, updatedAt: now })
      .where(eq(transfers.id, id))
      .run();
    if (t.fee === 0 && current.feeEntryId !== null) tx.delete(entries).where(eq(entries.id, current.feeEntryId)).run();
  });
}

export type DeletedTransfer = { transfer: Transfer; fee: Entry | undefined };

/** Deletes a transfer and its fee. Returns both, so Undo can put them back. */
export function deleteTransfer(id: number): DeletedTransfer | undefined {
  return db.transaction((tx) => {
    const transfer = tx.delete(transfers).where(eq(transfers.id, id)).returning().get();
    if (!transfer) return undefined;
    const fee = transfer.feeEntryId === null ? undefined : tx.delete(entries).where(eq(entries.id, transfer.feeEntryId)).returning().get();
    return { transfer, fee };
  });
}

export function restoreTransfer(saved: DeletedTransfer): void {
  db.transaction((tx) => {
    if (saved.fee) tx.insert(entries).values(saved.fee).onConflictDoNothing().run();
    tx.insert(transfers)
      .values({ ...saved.transfer, feeEntryId: saved.fee ? saved.transfer.feeEntryId : null })
      .onConflictDoNothing()
      .run();
  });
}

// ─── Balance corrections ────────────────────────────────────────────────────

/**
 * "Set balance": makes the account hold `target` at the end of `epochDay` by
 * saving the difference as a correction (not income or expense). Returns the
 * correction, or null when the balance was already right.
 */
export function setBalance(
  accountId: number,
  currency: string,
  target: number,
  epochDay: number,
  now: number = Date.now(),
): Adjustment | null {
  if (!Number.isSafeInteger(target)) throw new AccountError('Type the amount the account holds.');
  assertAccount(accountId);
  const current = accountBalance(accountId, currency, epochDay);
  const diff = target - current;
  if (diff === 0) return null;
  return db.insert(adjustments).values({ accountId, amount: diff, currency, epochDay, note: null, createdAt: now }).returning().get();
}

export function deleteAdjustment(id: number): Adjustment | undefined {
  return db.delete(adjustments).where(eq(adjustments.id, id)).returning().get();
}

export function restoreAdjustment(row: Adjustment): void {
  db.insert(adjustments).values(row).onConflictDoNothing().run();
}
