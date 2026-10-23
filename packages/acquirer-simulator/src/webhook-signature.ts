import { createHmac, timingSafeEqual } from 'node:crypto';

export const WEBHOOK_SIGNATURE_HEADER = 'x-acquirer-signature';

export const signWebhookPayload = (body: string, secret: string): string =>
  createHmac('sha256', secret).update(body).digest('hex');

export const verifyWebhookSignature = (body: string, signature: string, secret: string): boolean => {
  const expected = Buffer.from(signWebhookPayload(body, secret), 'hex');
  const actual = Buffer.from(signature, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};
