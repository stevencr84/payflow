import type { CardSummary, PaymentSnapshot, PaymentStatus } from '@payflow/domain';
import type { RefundPaymentResult } from '../application/refund-payment.js';

export interface PaymentResource {
  readonly id: string;
  readonly status: PaymentStatus;
  readonly statusReason: string | null;
  readonly amountMinor: number;
  readonly currency: string;
  readonly refundedAmountMinor: number;
  readonly card: CardSummary;
  readonly acquirerReference: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RefundResource {
  readonly refundId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly payment: PaymentResource;
}

export const presentPayment = (payment: PaymentSnapshot): PaymentResource => ({
  id: payment.id,
  status: payment.status,
  statusReason: payment.statusReason,
  amountMinor: payment.amount.amountMinor,
  currency: payment.amount.currency,
  refundedAmountMinor: payment.refundedAmount.amountMinor,
  card: payment.card,
  acquirerReference: payment.acquirerReference,
  createdAt: payment.createdAt.toISOString(),
  updatedAt: payment.updatedAt.toISOString(),
});

export const presentRefund = (result: RefundPaymentResult): RefundResource => ({
  refundId: result.refundId,
  amountMinor: result.amount.amountMinor,
  currency: result.amount.currency,
  payment: presentPayment(result.payment),
});
