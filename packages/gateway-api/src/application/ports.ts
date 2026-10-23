import type { Money, Payment, PaymentCard, PaymentEvent } from '@payflow/domain';

export interface PaymentRepository {
  findById(paymentId: string): Promise<Payment | null>;
  save(payment: Payment): Promise<void>;
}

export interface AuthorizationSubmission {
  readonly paymentId: string;
  readonly amount: Money;
  readonly card: PaymentCard;
}

export type SubmissionOutcome =
  | { readonly kind: 'accepted'; readonly acquirerReference: string }
  | { readonly kind: 'timed_out' }
  | { readonly kind: 'unavailable'; readonly reason: string };

export interface AcquirerGateway {
  readonly acquirerId: string;
  submitAuthorization(submission: AuthorizationSubmission): Promise<SubmissionOutcome>;
}

export interface PaymentEventHandler {
  handle(events: readonly PaymentEvent[]): Promise<void>;
}

export interface Clock {
  now(): Date;
}

export type IdGenerator = (prefix: 'pay' | 'ref') => string;
