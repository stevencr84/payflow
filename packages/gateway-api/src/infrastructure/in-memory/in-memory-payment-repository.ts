import { Payment, type PaymentSnapshot } from '@payflow/domain';
import { PaymentVersionConflictError } from '../../application/errors.js';
import type { PaymentRepository } from '../../application/ports.js';

export class InMemoryPaymentRepository implements PaymentRepository {
  private readonly snapshots = new Map<string, PaymentSnapshot>();

  findById(paymentId: string): Promise<Payment | null> {
    const snapshot = this.snapshots.get(paymentId);
    return Promise.resolve(snapshot ? Payment.rehydrate(snapshot) : null);
  }

  save(payment: Payment): Promise<void> {
    const storedVersion = this.snapshots.get(payment.id)?.version ?? 0;
    if (storedVersion !== payment.version) {
      return Promise.reject(new PaymentVersionConflictError(payment.id));
    }
    payment.markPersisted();
    this.snapshots.set(payment.id, payment.toSnapshot());
    return Promise.resolve();
  }
}
