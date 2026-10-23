import { Money } from '@payflow/domain';
import { describe, expect, it } from 'vitest';
import { capturePosting, refundPosting, type JournalStore } from '../src/index.js';

const capture = capturePosting({
  paymentId: 'pay_1',
  merchantId: 'merchant_1',
  acquirerId: 'acq',
  amount: Money.of(1_000, 'GBP'),
  occurredAt: new Date('2026-01-01T00:00:00Z'),
});

/** Behaviour every {@link JournalStore} implementation must satisfy. */
export const describeJournalStoreContract = (name: string, createStore: () => JournalStore): void => {
  describe(`${name} (JournalStore contract)`, () => {
    it('appends a transaction once and reports duplicates', async () => {
      const store = createStore();

      await expect(store.append(capture)).resolves.toBe('appended');
      await expect(store.append(capture)).resolves.toBe('duplicate');
      await expect(store.transactionsForPayment('pay_1')).resolves.toHaveLength(1);
    });

    it('appends exactly once when the same transaction is posted concurrently', async () => {
      const store = createStore();

      const results = await Promise.all(Array.from({ length: 10 }, () => store.append(capture)));

      expect(results.filter((result) => result === 'appended')).toHaveLength(1);
      await expect(store.transactionsForPayment('pay_1')).resolves.toHaveLength(1);
    });

    it('returns entries filtered by account and currency', async () => {
      const store = createStore();
      await store.append(capture);

      const entries = await store.entriesFor('merchant:merchant_1:payable', 'GBP');

      expect(entries).toEqual([
        { accountId: 'merchant:merchant_1:payable', direction: 'credit', amount: Money.of(1_000, 'GBP') },
      ]);
      await expect(store.entriesFor('merchant:merchant_1:payable', 'USD')).resolves.toEqual([]);
    });

    it('returns transactions for a payment with their entries', async () => {
      const store = createStore();
      const refund = refundPosting({
        refundId: 'ref_1',
        paymentId: 'pay_1',
        merchantId: 'merchant_1',
        acquirerId: 'acq',
        amount: Money.of(250, 'GBP'),
        occurredAt: new Date('2026-01-02T00:00:00Z'),
      });
      await store.append(capture);
      await store.append(refund);

      await expect(store.transactionsForPayment('pay_1')).resolves.toEqual([capture, refund]);
      await expect(store.transactionsForPayment('pay_unknown')).resolves.toEqual([]);
    });
  });
};
