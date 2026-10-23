import type { CardSummary } from './card.js';
import { DomainError } from './errors.js';
import { Money } from './money.js';
import type { PaymentEvent } from './payment-events.js';

export const PAYMENT_STATUSES = [
  'initiated',
  'processing',
  'authorized',
  'declined',
  'failed',
  'partially_refunded',
  'refunded',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const ALLOWED_TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
  initiated: ['processing'],
  processing: ['authorized', 'declined', 'failed'],
  authorized: ['partially_refunded', 'refunded'],
  partially_refunded: ['partially_refunded', 'refunded'],
  declined: [],
  failed: [],
  refunded: [],
};

export const canTransition = (from: PaymentStatus, to: PaymentStatus): boolean =>
  ALLOWED_TRANSITIONS[from].includes(to);

export interface PaymentSnapshot {
  readonly id: string;
  readonly merchantId: string;
  readonly amount: Money;
  readonly card: CardSummary;
  readonly status: PaymentStatus;
  readonly refundedAmount: Money;
  readonly acquirerReference: string | null;
  readonly statusReason: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly version: number;
}

export interface InitiatePaymentParams {
  readonly id: string;
  readonly merchantId: string;
  readonly amount: Money;
  readonly card: CardSummary;
  readonly now: Date;
}

/**
 * Payment aggregate root. Every state change goes through the transition table and records a
 * domain event; callers persist the aggregate and then publish {@link Payment.pullEvents}.
 */
export class Payment {
  private pendingEvents: PaymentEvent[] = [];

  private constructor(private state: PaymentSnapshot) {}

  static initiate({ id, merchantId, amount, card, now }: InitiatePaymentParams): Payment {
    if (amount.isZero) {
      throw new DomainError('invalid_amount', 'Payment amount must be greater than zero');
    }
    const payment = new Payment({
      id,
      merchantId,
      amount,
      card,
      status: 'initiated',
      refundedAmount: Money.zero(amount.currency),
      acquirerReference: null,
      statusReason: null,
      createdAt: now,
      updatedAt: now,
      version: 0,
    });
    payment.record({ type: 'payment.initiated', amount, occurredAt: now });
    return payment;
  }

  static rehydrate(snapshot: PaymentSnapshot): Payment {
    return new Payment(snapshot);
  }

  get id(): string {
    return this.state.id;
  }

  get merchantId(): string {
    return this.state.merchantId;
  }

  get status(): PaymentStatus {
    return this.state.status;
  }

  get version(): number {
    return this.state.version;
  }

  get isAwaitingAcquirerOutcome(): boolean {
    return this.state.status === 'processing';
  }

  get refundableAmount(): Money {
    return this.state.amount.subtract(this.state.refundedAmount);
  }

  toSnapshot(): PaymentSnapshot {
    return this.state;
  }

  markSubmitted(now: Date): void {
    this.transitionTo('processing', now);
    this.record({ type: 'payment.submitted', occurredAt: now });
  }

  authorize(acquirerReference: string, now: Date): void {
    this.transitionTo('authorized', now, { acquirerReference });
    this.record({
      type: 'payment.authorized',
      amount: this.state.amount,
      acquirerReference,
      occurredAt: now,
    });
  }

  decline(acquirerReference: string, reason: string, now: Date): void {
    this.transitionTo('declined', now, { acquirerReference, statusReason: reason });
    this.record({ type: 'payment.declined', acquirerReference, reason, occurredAt: now });
  }

  fail(reason: string, now: Date): void {
    this.transitionTo('failed', now, { statusReason: reason });
    this.record({ type: 'payment.failed', reason, occurredAt: now });
  }

  refund(refundId: string, amount: Money, now: Date): void {
    if (amount.isZero) {
      throw new DomainError('invalid_amount', 'Refund amount must be greater than zero');
    }
    if (amount.isGreaterThan(this.refundableAmount)) {
      throw new DomainError(
        'refund_exceeds_captured_amount',
        `Refund of ${amount.toString()} exceeds refundable ${this.refundableAmount.toString()}`,
      );
    }
    const refundedAmount = this.state.refundedAmount.add(amount);
    const nextStatus = refundedAmount.equals(this.state.amount) ? 'refunded' : 'partially_refunded';
    this.transitionTo(nextStatus, now, { refundedAmount });
    this.record({
      type: 'payment.refunded',
      refundId,
      amount,
      totalRefunded: refundedAmount,
      occurredAt: now,
    });
  }

  /** Called by a repository once a save guarded by {@link Payment.version} succeeded. */
  markPersisted(): void {
    this.state = { ...this.state, version: this.state.version + 1 };
  }

  pullEvents(): readonly PaymentEvent[] {
    const events = this.pendingEvents;
    this.pendingEvents = [];
    return events;
  }

  private transitionTo(
    next: PaymentStatus,
    now: Date,
    changes: Partial<Pick<PaymentSnapshot, 'acquirerReference' | 'statusReason' | 'refundedAmount'>> = {},
  ): void {
    if (!canTransition(this.state.status, next)) {
      throw new DomainError(
        'invalid_state_transition',
        `Payment ${this.state.id} cannot move from ${this.state.status} to ${next}`,
      );
    }
    this.state = { ...this.state, ...changes, status: next, updatedAt: now };
  }

  private record(event: DistributiveOmit<PaymentEvent, 'paymentId' | 'merchantId'>): void {
    this.pendingEvents.push({
      ...event,
      paymentId: this.state.id,
      merchantId: this.state.merchantId,
    });
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
