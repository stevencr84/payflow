import { Money, parseCurrency, type Currency } from '@payflow/domain';
import type {
  AppendResult,
  EntryDirection,
  JournalEntry,
  JournalStore,
  LedgerTransaction,
  TransactionKind,
} from '@payflow/ledger';
import type { SqliteDatabase } from './database.js';

interface TransactionRow {
  id: string;
  kind: TransactionKind;
  payment_id: string;
  occurred_at: string;
}

interface EntryRow {
  account_id: string;
  direction: EntryDirection;
  amount_minor: number;
  currency: string;
}

const toEntry = (row: EntryRow): JournalEntry => ({
  accountId: row.account_id,
  direction: row.direction,
  amount: Money.of(row.amount_minor, parseCurrency(row.currency)),
});

export class SqliteJournalStore implements JournalStore {
  private readonly appendTransaction: (transaction: LedgerTransaction) => AppendResult;
  private readonly selectEntriesForAccount;
  private readonly selectTransactionsForPayment;
  private readonly selectEntriesForTransaction;

  constructor(db: SqliteDatabase) {
    const insertTransaction = db.prepare<[TransactionRow]>(`
      INSERT OR IGNORE INTO ledger_transactions (id, kind, payment_id, occurred_at)
      VALUES (@id, @kind, @payment_id, @occurred_at)
    `);
    const insertEntry = db.prepare<[string, number, string, EntryDirection, number, Currency]>(`
      INSERT INTO ledger_entries (transaction_id, position, account_id, direction, amount_minor, currency)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    this.appendTransaction = db.transaction((transaction: LedgerTransaction): AppendResult => {
      const { changes } = insertTransaction.run({
        id: transaction.id,
        kind: transaction.kind,
        payment_id: transaction.paymentId,
        occurred_at: transaction.occurredAt.toISOString(),
      });
      if (changes === 0) {
        return 'duplicate';
      }
      transaction.entries.forEach((entry, position) => {
        insertEntry.run(
          transaction.id,
          position,
          entry.accountId,
          entry.direction,
          entry.amount.amountMinor,
          entry.amount.currency,
        );
      });
      return 'appended';
    });
    this.selectEntriesForAccount = db.prepare<[string, Currency], EntryRow>(`
      SELECT account_id, direction, amount_minor, currency FROM ledger_entries
      WHERE account_id = ? AND currency = ?
      ORDER BY rowid
    `);
    this.selectTransactionsForPayment = db.prepare<[string], TransactionRow>(
      'SELECT * FROM ledger_transactions WHERE payment_id = ? ORDER BY rowid',
    );
    this.selectEntriesForTransaction = db.prepare<[string], EntryRow>(`
      SELECT account_id, direction, amount_minor, currency FROM ledger_entries
      WHERE transaction_id = ?
      ORDER BY position
    `);
  }

  append(transaction: LedgerTransaction): Promise<AppendResult> {
    return Promise.resolve(this.appendTransaction(transaction));
  }

  entriesFor(accountId: string, currency: Currency): Promise<readonly JournalEntry[]> {
    return Promise.resolve(this.selectEntriesForAccount.all(accountId, currency).map(toEntry));
  }

  transactionsForPayment(paymentId: string): Promise<readonly LedgerTransaction[]> {
    const transactions = this.selectTransactionsForPayment.all(paymentId).map((row): LedgerTransaction => ({
      id: row.id,
      kind: row.kind,
      paymentId: row.payment_id,
      occurredAt: new Date(row.occurred_at),
      entries: this.selectEntriesForTransaction.all(row.id).map(toEntry),
    }));
    return Promise.resolve(transactions);
  }
}
