import { Money } from '@payflow/domain';
import { describe, expect, it } from 'vitest';
import { describeJournalStoreContract } from '../../ledger/test/journal-store.contract.js';
import type { PaymentRepository } from '../src/application/ports.js';
import type { IdempotencyRecord, IdempotencyStore } from '../src/http/idempotency/idempotency-store.js';
import { InMemoryIdempotencyStore } from '../src/infrastructure/in-memory/in-memory-idempotency-store.js';
import { InMemoryPaymentRepository } from '../src/infrastructure/in-memory/in-memory-payment-repository.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { SqliteIdempotencyStore } from '../src/infrastructure/sqlite/sqlite-idempotency-store.js';
import { SqliteJournalStore } from '../src/infrastructure/sqlite/sqlite-journal-store.js';
import { SqlitePaymentRepository } from '../src/infrastructure/sqlite/sqlite-payment-repository.js';
import { NOW, samplePayment } from './support/fixtures.js';

const LATER = new Date(NOW.getTime() + 1_000);

const describePaymentRepositoryContract = (name: string, create: () => PaymentRepository): void => {
  describe(`${name} (PaymentRepository contract)`, () => {
    it('returns null for an unknown payment', async () => {
      await expect(create().findById('pay_missing')).resolves.toBeNull();
    });

    it('round-trips a new payment', async () => {
      const repository = create();
      const payment = samplePayment();

      await repository.save(payment);

      const loaded = await repository.findById(payment.id);
      expect(loaded?.toSnapshot()).toEqual(payment.toSnapshot());
    });

    it('persists state changes on subsequent saves', async () => {
      const repository = create();
      const payment = samplePayment();
      await repository.save(payment);

      payment.markSubmitted(NOW);
      payment.authorize('acq_1', LATER);
      payment.refund('ref_1', Money.of(500, 'GBP'), LATER);
      await repository.save(payment);

      const loaded = await repository.findById(payment.id);
      expect(loaded?.toSnapshot()).toEqual(payment.toSnapshot());
      expect(loaded?.status).toBe('partially_refunded');
    });

    it('does not share mutable state with callers', async () => {
      const repository = create();
      const payment = samplePayment();
      await repository.save(payment);

      payment.markSubmitted(NOW);

      await expect(repository.findById(payment.id)).resolves.toMatchObject({ status: 'initiated' });
    });
  });
};

const record = (overrides: Partial<IdempotencyRecord> = {}): IdempotencyRecord => ({
  merchantId: 'merchant_a',
  key: 'key_1',
  requestFingerprint: 'fp',
  response: null,
  createdAt: NOW,
  ...overrides,
});

const describeIdempotencyStoreContract = (name: string, create: () => IdempotencyStore): void => {
  describe(`${name} (IdempotencyStore contract)`, () => {
    it('stores in-progress and completed records', async () => {
      const store = create();

      await store.save(record());
      await expect(store.find('merchant_a', 'key_1')).resolves.toEqual(record());

      const completed = record({ response: { statusCode: 202, body: '{"ok":true}' } });
      await store.save(completed);
      await expect(store.find('merchant_a', 'key_1')).resolves.toEqual(completed);
    });

    it('scopes keys per merchant', async () => {
      const store = create();
      await store.save(record());

      await expect(store.find('merchant_b', 'key_1')).resolves.toBeNull();
    });

    it('deletes records', async () => {
      const store = create();
      await store.save(record());

      await store.delete('merchant_a', 'key_1');

      await expect(store.find('merchant_a', 'key_1')).resolves.toBeNull();
    });
  });
};

describePaymentRepositoryContract('InMemoryPaymentRepository', () => new InMemoryPaymentRepository());
describePaymentRepositoryContract(
  'SqlitePaymentRepository',
  () => new SqlitePaymentRepository(openDatabase(':memory:')),
);
describeIdempotencyStoreContract('InMemoryIdempotencyStore', () => new InMemoryIdempotencyStore());
describeIdempotencyStoreContract(
  'SqliteIdempotencyStore',
  () => new SqliteIdempotencyStore(openDatabase(':memory:')),
);
describeJournalStoreContract('SqliteJournalStore', () => new SqliteJournalStore(openDatabase(':memory:')));
