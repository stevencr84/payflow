import type { Currency } from '@payflow/domain';
import type { JournalEntry, LedgerTransaction } from './transaction.js';

export type AppendResult = 'appended' | 'duplicate';

/** Append-only storage for ledger transactions. Appending an existing id must be a no-op. */
export interface JournalStore {
  append(transaction: LedgerTransaction): Promise<AppendResult>;
  entriesFor(accountId: string, currency: Currency): Promise<readonly JournalEntry[]>;
  transactionsForPayment(paymentId: string): Promise<readonly LedgerTransaction[]>;
}

export class InMemoryJournalStore implements JournalStore {
  private readonly transactions = new Map<string, LedgerTransaction>();

  append(transaction: LedgerTransaction): Promise<AppendResult> {
    if (this.transactions.has(transaction.id)) {
      return Promise.resolve('duplicate');
    }
    this.transactions.set(transaction.id, transaction);
    return Promise.resolve('appended');
  }

  entriesFor(accountId: string, currency: Currency): Promise<readonly JournalEntry[]> {
    const entries = [...this.transactions.values()]
      .flatMap((transaction) => transaction.entries)
      .filter((entry) => entry.accountId === accountId && entry.amount.currency === currency);
    return Promise.resolve(entries);
  }

  transactionsForPayment(paymentId: string): Promise<readonly LedgerTransaction[]> {
    const transactions = [...this.transactions.values()].filter(
      (transaction) => transaction.paymentId === paymentId,
    );
    return Promise.resolve(transactions);
  }
}
