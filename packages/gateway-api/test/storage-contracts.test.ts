import { Money } from '@payflow/domain';
import { describe, expect, it } from 'vitest';
import { describeJournalStoreContract } from '../../ledger/test/journal-store.contract.js';
import { PaymentVersionConflictError } from '../src/application/errors.js';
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

    it('advances the version on every successful save', async () => {
      const repository = create();
      const payment = samplePayment();

      await repository.save(payment);
      payment.markSubmitted(NOW);
      await repository.save(payment);

      expect(payment.version).toBe(2);
      await expect(repository.findById(payment.id)).resolves.toMatchObject({ version: 2 });
    });

    it('rejects a save decided on a stale version and keeps the winning state', async () => {
      const repository = create();
      await repository.save(samplePayment());
      const winner = await repository.findById('pay_1');
      const loser = await repository.findById('pay_1');
      if (!winner || !loser) {
        throw new Error('Expected the saved payment to load');
      }

      winner.markSubmitted(NOW);
      await repository.save(winner);
      loser.markSubmitted(LATER);

      await expect(repository.save(loser)).rejects.toBeInstanceOf(PaymentVersionConflictError);
      expect(loser.version).toBe(1);
      const stored = await repository.findById('pay_1');
      expect(stored?.toSnapshot()).toMatchObject({ version: 2, updatedAt: NOW });
    });

    it('rejects inserting a new payment whose id is already taken', async () => {
      const repository = create();
      await repository.save(samplePayment());

      await expect(repository.save(samplePayment())).rejects.toBeInstanceOf(PaymentVersionConflictError);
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
    it('claims a free key and returns the existing record once it is taken', async () => {
      const store = create();

      await expect(store.claim(record())).resolves.toBeNull();
      await expect(store.claim(record({ requestFingerprint: 'other' }))).resolves.toEqual(record());
    });

    it('stores completed responses', async () => {
      const store = create();
      await store.claim(record());

      const completed = record({ response: { statusCode: 202, body: '{"ok":true}' } });
      await store.save(completed);

      await expect(store.claim(record())).resolves.toEqual(completed);
    });

    it('scopes keys per merchant', async () => {
      const store = create();
      await store.claim(record());

      await expect(store.claim(record({ merchantId: 'merchant_b' }))).resolves.toBeNull();
    });

    it('frees deleted keys to be claimed again', async () => {
      const store = create();
      await store.claim(record());

      await store.delete('merchant_a', 'key_1');

      await expect(store.claim(record())).resolves.toBeNull();
    });

    it('lets exactly one of many concurrent claims win', async () => {
      const store = create();

      const results = await Promise.all(Array.from({ length: 10 }, () => store.claim(record())));

      expect(results.filter((existing) => existing === null)).toHaveLength(1);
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
