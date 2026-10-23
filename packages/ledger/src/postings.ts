import type { Money } from '@payflow/domain';
import { acquirerReceivableAccount, merchantPayableAccount } from './accounts.js';
import { createTransaction, type LedgerTransaction } from './transaction.js';

export interface CapturePostingParams {
  readonly paymentId: string;
  readonly merchantId: string;
  readonly acquirerId: string;
  readonly amount: Money;
  readonly occurredAt: Date;
}

export interface RefundPostingParams extends CapturePostingParams {
  readonly refundId: string;
}

/** Captured funds: the acquirer owes us (debit) and we owe the merchant (credit). */
export const capturePosting = (params: CapturePostingParams): LedgerTransaction =>
  createTransaction({
    id: `capture:${params.paymentId}`,
    kind: 'payment_capture',
    paymentId: params.paymentId,
    occurredAt: params.occurredAt,
    entries: [
      {
        accountId: acquirerReceivableAccount(params.acquirerId).id,
        direction: 'debit',
        amount: params.amount,
      },
      { accountId: merchantPayableAccount(params.merchantId).id, direction: 'credit', amount: params.amount },
    ],
  });

/** Refunded funds reverse the capture, in full or in part. */
export const refundPosting = (params: RefundPostingParams): LedgerTransaction =>
  createTransaction({
    id: `refund:${params.refundId}`,
    kind: 'refund',
    paymentId: params.paymentId,
    occurredAt: params.occurredAt,
    entries: [
      { accountId: merchantPayableAccount(params.merchantId).id, direction: 'debit', amount: params.amount },
      {
        accountId: acquirerReceivableAccount(params.acquirerId).id,
        direction: 'credit',
        amount: params.amount,
      },
    ],
  });
