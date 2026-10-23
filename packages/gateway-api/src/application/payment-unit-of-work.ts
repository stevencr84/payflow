import type { Payment } from '@payflow/domain';
import { PaymentNotFoundError } from './errors.js';
import type { PaymentEventHandler, PaymentRepository } from './ports.js';

/**
 * Loads and commits Payment aggregates. Event handlers run after the save and must be idempotent,
 * since a crash between the two steps is recovered by replaying the operation.
 */
export class PaymentUnitOfWork {
  constructor(
    private readonly repository: PaymentRepository,
    private readonly eventHandler: PaymentEventHandler,
  ) {}

  async load(paymentId: string): Promise<Payment> {
    const payment = await this.repository.findById(paymentId);
    if (!payment) {
      throw new PaymentNotFoundError(paymentId);
    }
    return payment;
  }

  async loadForMerchant(paymentId: string, merchantId: string): Promise<Payment> {
    const payment = await this.load(paymentId);
    if (payment.merchantId !== merchantId) {
      throw new PaymentNotFoundError(paymentId);
    }
    return payment;
  }

  async commit(payment: Payment): Promise<void> {
    await this.repository.save(payment);
    await this.eventHandler.handle(payment.pullEvents());
  }
}
