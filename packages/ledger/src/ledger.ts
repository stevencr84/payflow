import type { Currency } from '@payflow/domain';
import type { LedgerAccount } from './accounts.js';
import type { AppendResult, JournalStore } from './journal-store.js';
import type { JournalEntry, LedgerTransaction } from './transaction.js';

export interface AccountBalance {
  readonly accountId: string;
  readonly currency: Currency;
  /** Signed so that a positive balance sits on the account's normal side. */
  readonly balanceMinor: number;
}

const signedAmount = (account: LedgerAccount, entry: JournalEntry): number => {
  const increasesBalance = (account.type === 'asset') === (entry.direction === 'debit');
  return increasesBalance ? entry.amount.amountMinor : -entry.amount.amountMinor;
};

export class Ledger {
  constructor(private readonly store: JournalStore) {}

  post(transaction: LedgerTransaction): Promise<AppendResult> {
    return this.store.append(transaction);
  }

  async balanceOf(account: LedgerAccount, currency: Currency): Promise<AccountBalance> {
    const entries = await this.store.entriesFor(account.id, currency);
    const balanceMinor = entries.reduce((total, entry) => total + signedAmount(account, entry), 0);
    return { accountId: account.id, currency, balanceMinor };
  }

  transactionsForPayment(paymentId: string): Promise<readonly LedgerTransaction[]> {
    return this.store.transactionsForPayment(paymentId);
  }
}
