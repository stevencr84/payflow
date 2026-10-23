export class PaymentNotFoundError extends Error {
  constructor(readonly paymentId: string) {
    super(`Payment ${paymentId} was not found`);
    this.name = 'PaymentNotFoundError';
  }
}
