import {
  Money,
  Payment,
  PaymentCard,
  parseCurrency,
  type PaymentCardInput,
  type PaymentSnapshot,
} from '@payflow/domain';
import type { PaymentUnitOfWork } from './payment-unit-of-work.js';
import type { AcquirerGateway, Clock, IdGenerator, SubmissionOutcome } from './ports.js';

export interface CreatePaymentCommand {
  readonly merchantId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly card: PaymentCardInput;
}

export interface CreatePaymentResult {
  readonly payment: PaymentSnapshot;
  readonly submission: SubmissionOutcome['kind'];
}

export class CreatePayment {
  constructor(
    private readonly payments: PaymentUnitOfWork,
    private readonly acquirer: AcquirerGateway,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(command: CreatePaymentCommand): Promise<CreatePaymentResult> {
    const now = this.clock.now();
    const card = PaymentCard.create(command.card, now);
    const amount = Money.of(command.amountMinor, parseCurrency(command.currency));
    const payment = Payment.initiate({
      id: this.ids('pay'),
      merchantId: command.merchantId,
      amount,
      card: card.summary,
      now,
    });
    payment.markSubmitted(now);
    // Persist before calling out: the acquirer's webhook may arrive before submitAuthorization resolves.
    await this.payments.commit(payment);

    const outcome = await this.acquirer.submitAuthorization({ paymentId: payment.id, amount, card });
    if (outcome.kind === 'unavailable') {
      payment.fail(outcome.reason, this.clock.now());
      await this.payments.commit(payment);
    }
    return { payment: payment.toSnapshot(), submission: outcome.kind };
  }
}
