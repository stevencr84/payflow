import { Money } from '@payflow/domain';
import { describe, expect, it } from 'vitest';
import {
  InMemoryJournalStore,
  Ledger,
  acquirerReceivableAccount,
  capturePosting,
  createTransaction,
  merchantPayableAccount,
  refundPosting,
} from '../src/index.js';
import { describeJournalStoreContract } from './journal-store.contract.js';

const AT = new Date('2026-01-01T00:00:00Z');
const gbp = (amountMinor: number): Money => Money.of(amountMinor, 'GBP');

const paymentRefs = { paymentId: 'pay_1', merchantId: 'merchant_1', acquirerId: 'acq', occurredAt: AT };

describe('createTransaction', () => {
  it('rejects unbalanced transactions', () => {
    expect(() =>
      createTransaction({
        id: 'tx',
        kind: 'payment_capture',
        paymentId: 'pay_1',
        occurredAt: AT,
        entries: [
          { accountId: 'a', direction: 'debit', amount: gbp(100) },
          { accountId: 'b', direction: 'credit', amount: gbp(99) },
        ],
      }),
    ).toThrow(expect.objectContaining({ code: 'unbalanced_transaction' }));
  });

  it.each([
    ['a single entry', [{ accountId: 'a', direction: 'debit' as const, amount: gbp(1) }]],
    [
      'a zero amount',
      [
        { accountId: 'a', direction: 'debit' as const, amount: gbp(0) },
        { accountId: 'b', direction: 'credit' as const, amount: gbp(0) },
      ],
    ],
    [
      'mixed currencies',
      [
        { accountId: 'a', direction: 'debit' as const, amount: gbp(1) },
        { accountId: 'b', direction: 'credit' as const, amount: Money.of(1, 'USD') },
      ],
    ],
  ])('rejects %s', (_label, entries) => {
    expect(() =>
      createTransaction({ id: 'tx', kind: 'refund', paymentId: 'pay_1', occurredAt: AT, entries }),
    ).toThrow(expect.objectContaining({ code: 'invalid_entry' }));
  });
});

describe('Ledger', () => {
  const merchant = merchantPayableAccount('merchant_1');
  const acquirer = acquirerReceivableAccount('acq');

  it('credits the merchant and debits the acquirer on capture', async () => {
    const ledger = new Ledger(new InMemoryJournalStore());

    await ledger.post(capturePosting({ ...paymentRefs, amount: gbp(1_000) }));

    await expect(ledger.balanceOf(merchant, 'GBP')).resolves.toMatchObject({ balanceMinor: 1_000 });
    await expect(ledger.balanceOf(acquirer, 'GBP')).resolves.toMatchObject({ balanceMinor: 1_000 });
  });

  it('reverses partial refunds against both accounts', async () => {
    const ledger = new Ledger(new InMemoryJournalStore());

    await ledger.post(capturePosting({ ...paymentRefs, amount: gbp(1_000) }));
    await ledger.post(refundPosting({ ...paymentRefs, refundId: 'ref_1', amount: gbp(300) }));
    await ledger.post(refundPosting({ ...paymentRefs, refundId: 'ref_2', amount: gbp(200) }));

    await expect(ledger.balanceOf(merchant, 'GBP')).resolves.toMatchObject({ balanceMinor: 500 });
    await expect(ledger.balanceOf(acquirer, 'GBP')).resolves.toMatchObject({ balanceMinor: 500 });
  });

  it('ignores a replayed posting', async () => {
    const ledger = new Ledger(new InMemoryJournalStore());
    const posting = capturePosting({ ...paymentRefs, amount: gbp(1_000) });

    await expect(ledger.post(posting)).resolves.toBe('appended');
    await expect(ledger.post(posting)).resolves.toBe('duplicate');
    await expect(ledger.balanceOf(merchant, 'GBP')).resolves.toMatchObject({ balanceMinor: 1_000 });
  });

  it('keeps balances per currency', async () => {
    const ledger = new Ledger(new InMemoryJournalStore());

    await ledger.post(capturePosting({ ...paymentRefs, amount: gbp(1_000) }));
    await ledger.post(capturePosting({ ...paymentRefs, paymentId: 'pay_2', amount: Money.of(500, 'JPY') }));

    await expect(ledger.balanceOf(merchant, 'JPY')).resolves.toMatchObject({ balanceMinor: 500 });
  });
});

describeJournalStoreContract('InMemoryJournalStore', () => new InMemoryJournalStore());
