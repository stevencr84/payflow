import { describe, expect, it } from 'vitest';
import {
  Money,
  PAYMENT_STATUSES,
  Payment,
  canTransition,
  type CardSummary,
  type PaymentStatus,
} from '../src/index.js';

const T0 = new Date('2026-01-01T00:00:00Z');
const T1 = new Date('2026-01-01T00:00:01Z');

const CARD: CardSummary = {
  brand: 'visa',
  last4: '4242',
  expiryMonth: 12,
  expiryYear: 2030,
  holderName: 'Ada Lovelace',
};

const newPayment = (amountMinor = 1_000): Payment =>
  Payment.initiate({
    id: 'pay_1',
    merchantId: 'merchant_1',
    amount: Money.of(amountMinor, 'GBP'),
    card: CARD,
    now: T0,
  });

const authorizedPayment = (amountMinor = 1_000): Payment => {
  const payment = newPayment(amountMinor);
  payment.markSubmitted(T0);
  payment.authorize('acq_1', T1);
  payment.pullEvents();
  return payment;
};

describe('Payment state machine', () => {
  const allowed: readonly [PaymentStatus, PaymentStatus][] = [
    ['initiated', 'processing'],
    ['processing', 'authorized'],
    ['processing', 'declined'],
    ['processing', 'failed'],
    ['authorized', 'partially_refunded'],
    ['authorized', 'refunded'],
    ['partially_refunded', 'partially_refunded'],
    ['partially_refunded', 'refunded'],
  ];

  it('allows exactly the documented transitions', () => {
    const actual = PAYMENT_STATUSES.flatMap((from) =>
      PAYMENT_STATUSES.filter((to) => canTransition(from, to)).map((to) => [from, to]),
    );

    expect(actual).toEqual(allowed);
  });
});

describe('Payment', () => {
  it('starts initiated and records an initiated event', () => {
    const payment = newPayment();

    expect(payment.status).toBe('initiated');
    expect(payment.pullEvents()).toEqual([
      expect.objectContaining({
        type: 'payment.initiated',
        paymentId: 'pay_1',
        merchantId: 'merchant_1',
        occurredAt: T0,
      }),
    ]);
  });

  it('rejects a zero amount', () => {
    expect(() => newPayment(0)).toThrow(expect.objectContaining({ code: 'invalid_amount' }));
  });

  it('drains pending events once pulled', () => {
    const payment = newPayment();
    payment.pullEvents();

    expect(payment.pullEvents()).toEqual([]);
  });

  it('moves through submission and authorization', () => {
    const payment = newPayment();
    payment.markSubmitted(T0);

    expect(payment.isAwaitingAcquirerOutcome).toBe(true);

    payment.authorize('acq_1', T1);

    expect(payment.status).toBe('authorized');
    expect(payment.toSnapshot()).toMatchObject({ acquirerReference: 'acq_1', updatedAt: T1 });
    expect(payment.pullEvents().map((event) => event.type)).toEqual([
      'payment.initiated',
      'payment.submitted',
      'payment.authorized',
    ]);
  });

  it('records the decline reason', () => {
    const payment = newPayment();
    payment.markSubmitted(T0);
    payment.decline('acq_1', 'insufficient_funds', T1);

    expect(payment.toSnapshot()).toMatchObject({
      status: 'declined',
      statusReason: 'insufficient_funds',
    });
  });

  it('fails when the acquirer rejects the submission', () => {
    const payment = newPayment();
    payment.markSubmitted(T0);
    payment.fail('acquirer_unavailable', T1);

    expect(payment.toSnapshot()).toMatchObject({
      status: 'failed',
      statusReason: 'acquirer_unavailable',
    });
  });

  it('rejects transitions outside the table', () => {
    const payment = newPayment();

    expect(() => {
      payment.authorize('acq_1', T1);
    }).toThrow(expect.objectContaining({ code: 'invalid_state_transition' }));
    expect(payment.status).toBe('initiated');
  });

  describe('refunds', () => {
    it('supports partial refunds until fully refunded', () => {
      const payment = authorizedPayment(1_000);

      payment.refund('ref_1', Money.of(400, 'GBP'), T1);

      expect(payment.status).toBe('partially_refunded');
      expect(payment.refundableAmount.amountMinor).toBe(600);

      payment.refund('ref_2', Money.of(600, 'GBP'), T1);

      expect(payment.status).toBe('refunded');
      expect(payment.refundableAmount.isZero).toBe(true);
      expect(payment.pullEvents()).toEqual([
        expect.objectContaining({ type: 'payment.refunded', refundId: 'ref_1' }),
        expect.objectContaining({
          type: 'payment.refunded',
          refundId: 'ref_2',
          totalRefunded: Money.of(1_000, 'GBP'),
        }),
      ]);
    });

    it('rejects refunds above the remaining captured amount', () => {
      const payment = authorizedPayment(1_000);
      payment.refund('ref_1', Money.of(900, 'GBP'), T1);

      expect(() => {
        payment.refund('ref_2', Money.of(101, 'GBP'), T1);
      }).toThrow(expect.objectContaining({ code: 'refund_exceeds_captured_amount' }));
    });

    it('rejects zero and cross-currency refunds', () => {
      const payment = authorizedPayment();

      expect(() => {
        payment.refund('ref_1', Money.of(0, 'GBP'), T1);
      }).toThrow(expect.objectContaining({ code: 'invalid_amount' }));
      expect(() => {
        payment.refund('ref_1', Money.of(1, 'USD'), T1);
      }).toThrow(expect.objectContaining({ code: 'currency_mismatch' }));
    });

    it('rejects refunds on payments that were never captured', () => {
      const payment = newPayment();

      expect(() => {
        payment.refund('ref_1', Money.of(1, 'GBP'), T1);
      }).toThrow(expect.objectContaining({ code: 'invalid_state_transition' }));
    });
  });

  it('starts unversioned and only advances its version when persisted', () => {
    const payment = authorizedPayment();
    expect(payment.version).toBe(0);

    payment.markPersisted();
    payment.markPersisted();

    expect(payment.version).toBe(2);
    expect(Payment.rehydrate(payment.toSnapshot()).version).toBe(2);
  });

  it('round-trips through a snapshot', () => {
    const original = authorizedPayment();
    const restored = Payment.rehydrate(original.toSnapshot());

    expect(restored.toSnapshot()).toEqual(original.toSnapshot());
    expect(restored.pullEvents()).toEqual([]);
  });
});
