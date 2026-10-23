import { CARD_BRANDS, Money, PAYMENT_STATUSES, Payment, parseCurrency } from '@payflow/domain';
import { PaymentVersionConflictError } from '../../application/errors.js';
import type { PaymentRepository } from '../../application/ports.js';
import type { SqliteDatabase } from './database.js';

interface PaymentRow {
  id: string;
  merchant_id: string;
  amount_minor: number;
  currency: string;
  refunded_amount_minor: number;
  status: string;
  status_reason: string | null;
  acquirer_reference: string | null;
  card_brand: string;
  card_last4: string;
  card_expiry_month: number;
  card_expiry_year: number;
  card_holder_name: string;
  created_at: string;
  updated_at: string;
  version: number;
}

const parseEnum = <T extends string>(allowed: readonly T[], value: string, column: string): T => {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`Unexpected value "${value}" in column ${column}`);
  }
  return value as T;
};

const toRow = (payment: Payment): PaymentRow => {
  const snapshot = payment.toSnapshot();
  return {
    id: snapshot.id,
    merchant_id: snapshot.merchantId,
    amount_minor: snapshot.amount.amountMinor,
    currency: snapshot.amount.currency,
    refunded_amount_minor: snapshot.refundedAmount.amountMinor,
    status: snapshot.status,
    status_reason: snapshot.statusReason,
    acquirer_reference: snapshot.acquirerReference,
    card_brand: snapshot.card.brand,
    card_last4: snapshot.card.last4,
    card_expiry_month: snapshot.card.expiryMonth,
    card_expiry_year: snapshot.card.expiryYear,
    card_holder_name: snapshot.card.holderName,
    created_at: snapshot.createdAt.toISOString(),
    updated_at: snapshot.updatedAt.toISOString(),
    version: snapshot.version,
  };
};

const fromRow = (row: PaymentRow): Payment => {
  const currency = parseCurrency(row.currency);
  return Payment.rehydrate({
    id: row.id,
    merchantId: row.merchant_id,
    amount: Money.of(row.amount_minor, currency),
    refundedAmount: Money.of(row.refunded_amount_minor, currency),
    status: parseEnum(PAYMENT_STATUSES, row.status, 'status'),
    statusReason: row.status_reason,
    acquirerReference: row.acquirer_reference,
    card: {
      brand: parseEnum(CARD_BRANDS, row.card_brand, 'card_brand'),
      last4: row.card_last4,
      expiryMonth: row.card_expiry_month,
      expiryYear: row.card_expiry_year,
      holderName: row.card_holder_name,
    },
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    version: row.version,
  });
};

export class SqlitePaymentRepository implements PaymentRepository {
  private readonly selectById;
  private readonly insertIfAbsent;
  private readonly updateIfVersionMatches;

  constructor(db: SqliteDatabase) {
    this.selectById = db.prepare<[string], PaymentRow>('SELECT * FROM payments WHERE id = ?');
    this.insertIfAbsent = db.prepare<[PaymentRow]>(`
      INSERT INTO payments (
        id, merchant_id, amount_minor, currency, refunded_amount_minor, status, status_reason,
        acquirer_reference, card_brand, card_last4, card_expiry_month, card_expiry_year,
        card_holder_name, created_at, updated_at, version
      ) VALUES (
        @id, @merchant_id, @amount_minor, @currency, @refunded_amount_minor, @status, @status_reason,
        @acquirer_reference, @card_brand, @card_last4, @card_expiry_month, @card_expiry_year,
        @card_holder_name, @created_at, @updated_at, @version + 1
      )
      ON CONFLICT (id) DO NOTHING
    `);
    this.updateIfVersionMatches = db.prepare<[PaymentRow]>(`
      UPDATE payments SET
        refunded_amount_minor = @refunded_amount_minor,
        status                = @status,
        status_reason         = @status_reason,
        acquirer_reference    = @acquirer_reference,
        updated_at            = @updated_at,
        version               = @version + 1
      WHERE id = @id AND version = @version
    `);
  }

  findById(paymentId: string): Promise<Payment | null> {
    const row = this.selectById.get(paymentId);
    return Promise.resolve(row ? fromRow(row) : null);
  }

  save(payment: Payment): Promise<void> {
    const row = toRow(payment);
    const statement = payment.version === 0 ? this.insertIfAbsent : this.updateIfVersionMatches;
    if (statement.run(row).changes === 0) {
      return Promise.reject(new PaymentVersionConflictError(payment.id));
    }
    payment.markPersisted();
    return Promise.resolve();
  }
}
