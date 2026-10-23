import type { PaymentUnitOfWork } from './payment-unit-of-work.js';
import type { Clock } from './ports.js';

export type AuthorizationOutcome =
  { readonly kind: 'approved' } | { readonly kind: 'declined'; readonly reason: string };

export interface ApplyAuthorizationOutcomeCommand {
  readonly paymentId: string;
  readonly acquirerReference: string;
  readonly outcome: AuthorizationOutcome;
}

/** `ignored` means the payment had already left `processing`, i.e. a duplicate or late delivery. */
export type ApplyAuthorizationOutcomeResult = 'applied' | 'ignored';

export class ApplyAuthorizationOutcome {
  constructor(
    private readonly payments: PaymentUnitOfWork,
    private readonly clock: Clock,
  ) {}

  async execute(command: ApplyAuthorizationOutcomeCommand): Promise<ApplyAuthorizationOutcomeResult> {
    const payment = await this.payments.load(command.paymentId);
    if (!payment.isAwaitingAcquirerOutcome) {
      return 'ignored';
    }
    const now = this.clock.now();
    if (command.outcome.kind === 'approved') {
      payment.authorize(command.acquirerReference, now);
    } else {
      payment.decline(command.acquirerReference, command.outcome.reason, now);
    }
    await this.payments.commit(payment);
    return 'applied';
  }
}
