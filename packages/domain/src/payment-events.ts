import type { Money } from './money.js';

interface PaymentEventBase {
  readonly paymentId: string;
  readonly merchantId: string;
  readonly occurredAt: Date;
}

export interface PaymentInitiated extends PaymentEventBase {
  readonly type: 'payment.initiated';
  readonly amount: Money;
}

export interface PaymentSubmitted extends PaymentEventBase {
  readonly type: 'payment.submitted';
}

export interface PaymentAuthorized extends PaymentEventBase {
  readonly type: 'payment.authorized';
  readonly amount: Money;
  readonly acquirerReference: string;
}

export interface PaymentDeclined extends PaymentEventBase {
  readonly type: 'payment.declined';
  readonly acquirerReference: string;
  readonly reason: string;
}

export interface PaymentFailed extends PaymentEventBase {
  readonly type: 'payment.failed';
  readonly reason: string;
}

export interface PaymentRefunded extends PaymentEventBase {
  readonly type: 'payment.refunded';
  readonly refundId: string;
  readonly amount: Money;
  readonly totalRefunded: Money;
}

export type PaymentEvent =
  PaymentInitiated | PaymentSubmitted | PaymentAuthorized | PaymentDeclined | PaymentFailed | PaymentRefunded;

export type PaymentEventType = PaymentEvent['type'];
