export class PaymentNotFoundError extends Error {
  constructor(readonly paymentId: string) {
    super(`Payment ${paymentId} was not found`);
    this.name = 'PaymentNotFoundError';
  }
}

export class PaymentVersionConflictError extends Error {
  constructor(readonly paymentId: string) {
    super(`Payment ${paymentId} was modified concurrently`);
    this.name = 'PaymentVersionConflictError';
  }
}
