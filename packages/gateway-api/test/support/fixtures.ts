import { SCENARIO_TEST_CARDS } from '@payflow/acquirer-simulator';
import { Money, Payment, type CardSummary } from '@payflow/domain';
import type { Clock, IdGenerator } from '../../src/application/ports.js';
import { createGateway, type Gateway, type GatewayConfig, type StorageConfig } from '../../src/index.js';

export const NOW = new Date('2026-01-15T10:00:00.000Z');
export const fixedClock: Clock = { now: () => NOW };

export const sequentialIds = (): IdGenerator => {
  let sequence = 0;
  return (prefix) => `${prefix}_${String(++sequence)}`;
};

export const MERCHANT_A = { apiKey: 'sk_test_merchant_a', merchantId: 'merchant_a' } as const;
export const MERCHANT_B = { apiKey: 'sk_test_merchant_b', merchantId: 'merchant_b' } as const;

export const testConfig = (storage: StorageConfig = { kind: 'memory' }): GatewayConfig => ({
  host: '127.0.0.1',
  port: 0,
  logLevel: 'silent',
  storage,
  apiKeys: {
    [MERCHANT_A.apiKey]: MERCHANT_A.merchantId,
    [MERCHANT_B.apiKey]: MERCHANT_B.merchantId,
  },
  acquirer: { id: 'simulator', webhookSecret: 'whsec_test_0123456789', latencyMs: 0, webhookDelayMs: 0 },
});

export const createTestGateway = (storage?: StorageConfig): Promise<Gateway> =>
  createGateway(testConfig(storage), { clock: fixedClock, ids: sequentialIds() });

export const paymentRequestBody = (cardNumber: string = SCENARIO_TEST_CARDS.approve) => ({
  amountMinor: 2_500,
  currency: 'GBP',
  card: {
    number: cardNumber,
    expiryMonth: 12,
    expiryYear: 2030,
    cvc: '123',
    holderName: 'Ada Lovelace',
  },
});

export const CARD_SUMMARY: CardSummary = {
  brand: 'visa',
  last4: '4242',
  expiryMonth: 12,
  expiryYear: 2030,
  holderName: 'Ada Lovelace',
};

export const samplePayment = (id = 'pay_1'): Payment =>
  Payment.initiate({
    id,
    merchantId: MERCHANT_A.merchantId,
    amount: Money.of(2_500, 'GBP'),
    card: CARD_SUMMARY,
    now: NOW,
  });
