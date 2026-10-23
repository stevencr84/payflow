import type { PaymentSnapshot } from '@payflow/domain';
import type { PaymentUnitOfWork } from './payment-unit-of-work.js';

export interface GetPaymentQuery {
  readonly merchantId: string;
  readonly paymentId: string;
}

export class GetPayment {
  constructor(private readonly payments: PaymentUnitOfWork) {}

  async execute(query: GetPaymentQuery): Promise<PaymentSnapshot> {
    const payment = await this.payments.loadForMerchant(query.paymentId, query.merchantId);
    return payment.toSnapshot();
  }
}
