import {
  AcquirerBadGatewayError,
  AcquirerTimeoutError,
  type AcquirerSimulator,
} from '@payflow/acquirer-simulator';
import type { AcquirerGateway, AuthorizationSubmission, SubmissionOutcome } from '../../application/ports.js';

export class SimulatedAcquirerGateway implements AcquirerGateway {
  constructor(
    private readonly simulator: AcquirerSimulator,
    readonly acquirerId: string,
  ) {}

  async submitAuthorization({
    paymentId,
    amount,
    card,
  }: AuthorizationSubmission): Promise<SubmissionOutcome> {
    try {
      const ack = await this.simulator.authorize({
        paymentReference: paymentId,
        amountMinor: amount.amountMinor,
        currency: amount.currency,
        card: {
          number: card.number.value,
          expiryMonth: card.expiry.month,
          expiryYear: card.expiry.year,
          cvc: card.cvc,
          holderName: card.holderName,
        },
      });
      return { kind: 'accepted', acquirerReference: ack.acquirerReference };
    } catch (error) {
      if (error instanceof AcquirerTimeoutError) {
        return { kind: 'timed_out' };
      }
      if (error instanceof AcquirerBadGatewayError) {
        return { kind: 'unavailable', reason: 'acquirer_bad_gateway' };
      }
      throw error;
    }
  }
}
