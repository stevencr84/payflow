import type { PaymentEvent } from '@payflow/domain';
import { capturePosting, refundPosting, type Ledger } from '@payflow/ledger';
import type { PaymentEventHandler } from './ports.js';

/** Projects money-moving payment events into the double-entry ledger. Safe to replay. */
export class LedgerProjection implements PaymentEventHandler {
  constructor(
    private readonly ledger: Ledger,
    private readonly acquirerId: string,
  ) {}

  async handle(events: readonly PaymentEvent[]): Promise<void> {
    for (const event of events) {
      await this.project(event);
    }
  }

  private async project(event: PaymentEvent): Promise<void> {
    const refs = {
      paymentId: event.paymentId,
      merchantId: event.merchantId,
      acquirerId: this.acquirerId,
      occurredAt: event.occurredAt,
    };
    switch (event.type) {
      case 'payment.authorized':
        await this.ledger.post(capturePosting({ ...refs, amount: event.amount }));
        return;
      case 'payment.refunded':
        await this.ledger.post(refundPosting({ ...refs, refundId: event.refundId, amount: event.amount }));
        return;
      case 'payment.initiated':
      case 'payment.submitted':
      case 'payment.declined':
      case 'payment.failed':
        return;
    }
  }
}
