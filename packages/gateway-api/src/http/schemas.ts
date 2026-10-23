import { WEBHOOK_EVENT_TYPES } from '@payflow/acquirer-simulator';
import { SUPPORTED_CURRENCIES } from '@payflow/domain';
import { z } from 'zod';

/** Boundary schemas check shape only; business rules (Luhn, expiry, refund limits) live in the domain. */

const amountMinor = z.int().positive().max(Number.MAX_SAFE_INTEGER);

export const createPaymentBody = z.strictObject({
  amountMinor,
  currency: z.enum(SUPPORTED_CURRENCIES),
  card: z.strictObject({
    number: z.string().min(1).max(32),
    expiryMonth: z.int(),
    expiryYear: z.int(),
    cvc: z.string().min(1).max(8),
    holderName: z.string().min(1).max(200),
  }),
});

export const paymentParams = z.strictObject({
  paymentId: z.string().min(1).max(64),
});

export const refundPaymentBody = z.strictObject({
  amountMinor,
});

export const acquirerWebhookBody = z.object({
  eventId: z.string().min(1),
  type: z.enum(WEBHOOK_EVENT_TYPES),
  paymentReference: z.string().min(1),
  acquirerReference: z.string().min(1),
  declineReason: z.string().min(1).optional(),
  occurredAt: z.iso.datetime(),
});

export type AcquirerWebhookBody = z.infer<typeof acquirerWebhookBody>;
