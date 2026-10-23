import type { Money } from '@payflow/domain';
import { LedgerError } from './errors.js';

export type EntryDirection = 'debit' | 'credit';

export type TransactionKind = 'payment_capture' | 'refund';

export interface JournalEntry {
  readonly accountId: string;
  readonly direction: EntryDirection;
  readonly amount: Money;
}

export interface LedgerTransaction {
  readonly id: string;
  readonly kind: TransactionKind;
  readonly paymentId: string;
  readonly occurredAt: Date;
  readonly entries: readonly JournalEntry[];
}

const sumOf = (entries: readonly JournalEntry[], direction: EntryDirection): number =>
  entries
    .filter((entry) => entry.direction === direction)
    .reduce((total, entry) => total + entry.amount.amountMinor, 0);

/** Builds a transaction, enforcing the double-entry invariant: debits equal credits. */
export const createTransaction = (transaction: LedgerTransaction): LedgerTransaction => {
  const { entries } = transaction;
  if (entries.length < 2) {
    throw new LedgerError('invalid_entry', 'A transaction needs at least two entries');
  }
  if (entries.some((entry) => entry.amount.isZero)) {
    throw new LedgerError('invalid_entry', 'Journal entries must have a positive amount');
  }
  const currencies = new Set(entries.map((entry) => entry.amount.currency));
  if (currencies.size !== 1) {
    throw new LedgerError('invalid_entry', 'All entries in a transaction must share one currency');
  }
  const debits = sumOf(entries, 'debit');
  const credits = sumOf(entries, 'credit');
  if (debits !== credits) {
    throw new LedgerError(
      'unbalanced_transaction',
      `Debits (${String(debits)}) must equal credits (${String(credits)})`,
    );
  }
  return transaction;
};
