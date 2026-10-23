import type { Payment, PaymentStatus } from '@payflow/domain';
import { InMemoryJournalStore, Ledger, merchantPayableAccount, type JournalStore } from '@payflow/ledger';
import { describe, expect, it } from 'vitest';
import {
  ApplyAuthorizationOutcome,
  type AuthorizationOutcome,
} from '../src/application/apply-authorization-outcome.js';
import { PaymentVersionConflictError } from '../src/application/errors.js';
import { LedgerProjection } from '../src/application/ledger-projection.js';
import { PaymentUnitOfWork } from '../src/application/payment-unit-of-work.js';
import type { PaymentRepository } from '../src/application/ports.js';
import { RefundPayment } from '../src/application/refund-payment.js';
import { InMemoryPaymentRepository } from '../src/infrastructure/in-memory/in-memory-payment-repository.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { SqliteJournalStore } from '../src/infrastructure/sqlite/sqlite-journal-store.js';
import { SqlitePaymentRepository } from '../src/infrastructure/sqlite/sqlite-payment-repository.js';
import { MERCHANT_A, NOW, fixedClock, samplePayment, sequentialIds } from './support/fixtures.js';

const CONCURRENCY = 10;
const CAPTURED_STATUSES: readonly PaymentStatus[] = ['authorized', 'partially_refunded', 'refunded'];

/** Delays loads so that every concurrent caller reads the same state before any of them commits. */
class SlowLoadRepository implements PaymentRepository {
  constructor(private readonly inner: PaymentRepository) {}

  async findById(paymentId: string): Promise<Payment | null> {
    const found = await this.inner.findById(paymentId);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return found;
  }

  save(payment: Payment): Promise<void> {
    return this.inner.save(payment);
  }
}

interface Storage {
  readonly repository: PaymentRepository;
  readonly journal: JournalStore;
}

const createHarness = ({ repository, journal }: Storage) => {
  const ledger = new Ledger(journal);
  const payments = new PaymentUnitOfWork(
    new SlowLoadRepository(repository),
    new LedgerProjection(ledger, 'acq'),
  );
  return {
    repository,
    ledger,
    payments,
    applyOutcome: new ApplyAuthorizationOutcome(payments, fixedClock),
    refundPayment: new RefundPayment(payments, fixedClock, sequentialIds()),
  };
};

type Harness = ReturnType<typeof createHarness>;

const seedProcessingPayment = async ({ payments }: Harness): Promise<string> => {
  const payment = samplePayment();
  payment.markSubmitted(NOW);
  await payments.commit(payment);
  return payment.id;
};

const seedAuthorizedPayment = async (harness: Harness): Promise<string> => {
  const paymentId = await seedProcessingPayment(harness);
  await harness.applyOutcome.execute({
    paymentId,
    acquirerReference: 'acq_seed',
    outcome: { kind: 'approved' },
  });
  return paymentId;
};

const race = <T>(count: number, operation: (index: number) => Promise<T>) =>
  Promise.allSettled(Array.from({ length: count }, (_, index) => operation(index)));

const fulfilledValues = <T>(results: readonly PromiseSettledResult<T>[]): T[] =>
  results.filter((result) => result.status === 'fulfilled').map((result) => result.value);

const expectOnlyVersionConflicts = (results: readonly PromiseSettledResult<unknown>[]): void => {
  for (const result of results) {
    if (result.status === 'rejected') {
      expect(result.reason).toBeInstanceOf(PaymentVersionConflictError);
    }
  }
};

/** The ledger is balanced against the payment when the merchant is owed exactly what was captured minus refunds. */
const expectLedgerToMatchPayment = async (
  { repository, ledger }: Harness,
  paymentId: string,
): Promise<void> => {
  const payment = await repository.findById(paymentId);
  if (!payment) {
    throw new Error(`Payment ${paymentId} was not persisted`);
  }
  const owedToMerchant = CAPTURED_STATUSES.includes(payment.status)
    ? payment.refundableAmount.amountMinor
    : 0;
  const payable = await ledger.balanceOf(merchantPayableAccount(MERCHANT_A.merchantId), 'GBP');
  expect(payable.balanceMinor).toBe(owedToMerchant);
};

const storages: readonly (readonly [string, () => Storage])[] = [
  ['in-memory', () => ({ repository: new InMemoryPaymentRepository(), journal: new InMemoryJournalStore() })],
  [
    'sqlite',
    () => {
      const db = openDatabase(':memory:');
      return { repository: new SqlitePaymentRepository(db), journal: new SqliteJournalStore(db) };
    },
  ],
];

describe.each(storages)('concurrent payment commands (%s storage)', (_name, createStorage) => {
  it('applies exactly one of many duplicate approval webhooks', async () => {
    const harness = createHarness(createStorage());
    const paymentId = await seedProcessingPayment(harness);

    const results = await race(CONCURRENCY, () =>
      harness.applyOutcome.execute({ paymentId, acquirerReference: 'acq_1', outcome: { kind: 'approved' } }),
    );

    expect(fulfilledValues(results)).toEqual(['applied']);
    expectOnlyVersionConflicts(results);
    await expect(harness.ledger.transactionsForPayment(paymentId)).resolves.toHaveLength(1);
    await expectLedgerToMatchPayment(harness, paymentId);
  });

  it('does not let a racing decline overwrite an approval that was already captured', async () => {
    const harness = createHarness(createStorage());
    const paymentId = await seedProcessingPayment(harness);
    const outcomes: readonly AuthorizationOutcome[] = [
      { kind: 'approved' },
      { kind: 'declined', reason: 'insufficient_funds' },
    ];

    const results = await race(CONCURRENCY, (index) =>
      harness.applyOutcome.execute({
        paymentId,
        acquirerReference: `acq_${String(index)}`,
        outcome: outcomes[index % outcomes.length] ?? { kind: 'approved' },
      }),
    );

    expect(fulfilledValues(results)).toEqual(['applied']);
    expectOnlyVersionConflicts(results);
    await expect(harness.repository.findById(paymentId)).resolves.toMatchObject({ status: 'authorized' });
    await expectLedgerToMatchPayment(harness, paymentId);
  });

  it('refunds at most the captured amount when many full refunds race', async () => {
    const harness = createHarness(createStorage());
    const paymentId = await seedAuthorizedPayment(harness);

    const results = await race(CONCURRENCY, () =>
      harness.refundPayment.execute({ merchantId: MERCHANT_A.merchantId, paymentId, amountMinor: 2_500 }),
    );

    expect(fulfilledValues(results)).toHaveLength(1);
    expectOnlyVersionConflicts(results);
    await expect(harness.repository.findById(paymentId)).resolves.toMatchObject({ status: 'refunded' });
    await expectLedgerToMatchPayment(harness, paymentId);
  });
});
