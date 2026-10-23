/** Asset accounts grow with debits; liability accounts grow with credits. */
export type AccountType = 'asset' | 'liability';

export interface LedgerAccount {
  readonly id: string;
  readonly type: AccountType;
}

/** What the platform owes a merchant for captured payments, net of refunds. */
export const merchantPayableAccount = (merchantId: string): LedgerAccount => ({
  id: `merchant:${merchantId}:payable`,
  type: 'liability',
});

/** What an acquirer owes the platform for captured payments, net of refunds. */
export const acquirerReceivableAccount = (acquirerId: string): LedgerAccount => ({
  id: `acquirer:${acquirerId}:receivable`,
  type: 'asset',
});
