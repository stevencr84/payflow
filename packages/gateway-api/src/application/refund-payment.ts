import { Money, type PaymentSnapshot } from '@payflow/domain';
import type { PaymentUnitOfWork } from './payment-unit-of-work.js';
import type { Clock, IdGenerator } from './ports.js';

export interface RefundPaymentCommand {
  readonly merchantId: string;
  readonly paymentId: string;
  readonly amountMinor: number;
}

export interface RefundPaymentResult {
  readonly refundId: string;
  readonly amount: Money;
  readonly payment: PaymentSnapshot;
}

export class RefundPayment {
  constructor(
    private readonly payments: PaymentUnitOfWork,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(command: RefundPaymentCommand): Promise<RefundPaymentResult> {
    const payment = await this.payments.loadForMerchant(command.paymentId, command.merchantId);
    const { currency } = payment.toSnapshot().amount;
    const amount = Money.of(command.amountMinor, currency);
    const refundId = this.ids('ref');
    payment.refund(refundId, amount, this.clock.now());
    await this.payments.commit(payment);
    return { refundId, amount, payment: payment.toSnapshot() };
  }
}
