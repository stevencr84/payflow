import {
  SCENARIO_TEST_CARDS,
  WEBHOOK_SIGNATURE_HEADER,
  signWebhookPayload,
} from '@payflow/acquirer-simulator';
import { acquirerReceivableAccount, merchantPayableAccount } from '@payflow/ledger';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Gateway, PaymentResource, RefundResource, StorageConfig } from '../src/index.js';
import {
  MERCHANT_A,
  MERCHANT_B,
  createTestGateway,
  paymentRequestBody,
  testConfig,
} from './support/fixtures.js';

const STORAGE_VARIANTS: readonly StorageConfig[] = [{ kind: 'memory' }, { kind: 'sqlite', path: ':memory:' }];

describe.each(STORAGE_VARIANTS)('payments API ($kind storage)', (storage) => {
  let gateway: Gateway;
  let idempotencyKeys = 0;

  beforeEach(async () => {
    gateway = await createTestGateway(storage);
  });

  afterEach(async () => {
    await gateway.close();
  });

  const authHeaders = (apiKey: string = MERCHANT_A.apiKey) => ({
    authorization: `Bearer ${apiKey}`,
    'idempotency-key': `key_${String(++idempotencyKeys)}`,
  });

  const createPayment = (body: object = paymentRequestBody(), apiKey?: string) =>
    gateway.app.inject({ method: 'POST', url: '/v1/payments', payload: body, headers: authHeaders(apiKey) });

  const getPayment = (paymentId: string, apiKey: string = MERCHANT_A.apiKey) =>
    gateway.app.inject({
      method: 'GET',
      url: `/v1/payments/${paymentId}`,
      headers: { authorization: `Bearer ${apiKey}` },
    });

  const refund = (paymentId: string, amountMinor: number) =>
    gateway.app.inject({
      method: 'POST',
      url: `/v1/payments/${paymentId}/refunds`,
      payload: { amountMinor },
      headers: authHeaders(),
    });

  const settledPayment = async (cardNumber: string): Promise<PaymentResource> => {
    const created = await createPayment(paymentRequestBody(cardNumber));
    await gateway.simulator.whenIdle();
    return (await getPayment(created.json<PaymentResource>().id)).json<PaymentResource>();
  };

  const balances = async () => ({
    merchant: (await gateway.ledger.balanceOf(merchantPayableAccount(MERCHANT_A.merchantId), 'GBP'))
      .balanceMinor,
    acquirer: (await gateway.ledger.balanceOf(acquirerReceivableAccount('simulator'), 'GBP')).balanceMinor,
  });

  describe('POST /v1/payments', () => {
    it('accepts the payment and returns a masked resource while authorization is pending', async () => {
      const response = await createPayment();

      expect(response.statusCode).toBe(202);
      expect(response.headers.location).toBe('/v1/payments/pay_1');
      expect(response.json()).toEqual({
        id: 'pay_1',
        status: 'processing',
        statusReason: null,
        amountMinor: 2_500,
        currency: 'GBP',
        refundedAmountMinor: 0,
        card: { brand: 'visa', last4: '4242', expiryMonth: 12, expiryYear: 2030, holderName: 'Ada Lovelace' },
        acquirerReference: null,
        createdAt: '2026-01-15T10:00:00.000Z',
        updatedAt: '2026-01-15T10:00:00.000Z',
      });
      expect(response.body).not.toContain(SCENARIO_TEST_CARDS.approve);
    });

    it('authorizes via the acquirer webhook and credits the merchant in the ledger', async () => {
      const payment = await settledPayment(SCENARIO_TEST_CARDS.approve);

      expect(payment.status).toBe('authorized');
      expect(payment.acquirerReference).toMatch(/^acq_/);
      await expect(balances()).resolves.toEqual({ merchant: 2_500, acquirer: 2_500 });
    });

    it('records declines without touching the ledger', async () => {
      const payment = await settledPayment(SCENARIO_TEST_CARDS.decline);

      expect(payment).toMatchObject({ status: 'declined', statusReason: 'card_declined' });
      await expect(balances()).resolves.toEqual({ merchant: 0, acquirer: 0 });
    });

    it('keeps a timed-out payment processing until the webhook resolves it', async () => {
      const created = await createPayment(paymentRequestBody(SCENARIO_TEST_CARDS.timeout));

      expect(created.statusCode).toBe(202);
      expect(created.json()).toMatchObject({ status: 'processing' });

      await gateway.simulator.whenIdle();

      await expect(getPayment('pay_1').then((r) => r.json<PaymentResource>())).resolves.toMatchObject({
        status: 'authorized',
      });
    });

    it('fails the payment when the acquirer returns 502', async () => {
      const created = await createPayment(paymentRequestBody(SCENARIO_TEST_CARDS.bad_gateway));
      await gateway.simulator.whenIdle();

      expect(created.json()).toMatchObject({ status: 'failed', statusReason: 'acquirer_bad_gateway' });
      await expect(getPayment('pay_1').then((r) => r.json<PaymentResource>())).resolves.toMatchObject({
        status: 'failed',
      });
    });

    it('replays the original response for a repeated idempotency key', async () => {
      const headers = authHeaders();
      const send = () =>
        gateway.app.inject({ method: 'POST', url: '/v1/payments', payload: paymentRequestBody(), headers });

      const first = await send();
      const second = await send();

      expect(second.statusCode).toBe(202);
      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(second.json<PaymentResource>().id).toBe(first.json<PaymentResource>().id);
      expect((await getPayment('pay_2')).statusCode).toBe(404);
    });

    it.each([
      ['a non-integer amount', { ...paymentRequestBody(), amountMinor: 10.5 }],
      ['an unsupported currency', { ...paymentRequestBody(), currency: 'XYZ' }],
      ['unknown fields', { ...paymentRequestBody(), surprise: true }],
      ['a missing card', { amountMinor: 100, currency: 'GBP' }],
    ])('rejects %s with 400', async (_label, body) => {
      const response = await createPayment(body);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'validation_failed' } });
    });

    it.each([
      ['invalid_card_number', paymentRequestBody('4242424242424241')],
      ['card_expired', { ...paymentRequestBody(), card: { ...paymentRequestBody().card, expiryYear: 2025 } }],
      ['invalid_cvc', { ...paymentRequestBody(), card: { ...paymentRequestBody().card, cvc: '12' } }],
    ])('rejects domain violations (%s) with 422', async (code, body) => {
      const response = await createPayment(body);

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ error: { code } });
    });

    it('requires a valid API key', async () => {
      const response = await createPayment(paymentRequestBody(), 'sk_wrong');

      expect(response.statusCode).toBe(401);
    });
  });

  describe('GET /v1/payments/:id', () => {
    it('hides other merchants payments', async () => {
      await createPayment();

      expect((await getPayment('pay_1', MERCHANT_B.apiKey)).statusCode).toBe(404);
    });

    it('returns 404 for unknown payments', async () => {
      const response = await getPayment('pay_missing');

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: { code: 'payment_not_found' } });
    });
  });

  describe('POST /v1/payments/:id/refunds', () => {
    it('supports partial refunds and reverses them in the ledger', async () => {
      const payment = await settledPayment(SCENARIO_TEST_CARDS.approve);

      const first = await refund(payment.id, 1_000);
      const second = await refund(payment.id, 1_500);

      expect(first.statusCode).toBe(201);
      expect(first.json<RefundResource>()).toMatchObject({
        amountMinor: 1_000,
        currency: 'GBP',
        payment: { status: 'partially_refunded', refundedAmountMinor: 1_000 },
      });
      expect(second.json<RefundResource>().payment).toMatchObject({
        status: 'refunded',
        refundedAmountMinor: 2_500,
      });
      await expect(balances()).resolves.toEqual({ merchant: 0, acquirer: 0 });

      const transactions = await gateway.ledger.transactionsForPayment(payment.id);
      expect(transactions.map((transaction) => transaction.kind)).toEqual([
        'payment_capture',
        'refund',
        'refund',
      ]);
    });

    it('rejects refunds exceeding the captured amount', async () => {
      const payment = await settledPayment(SCENARIO_TEST_CARDS.approve);

      const response = await refund(payment.id, 2_501);

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ error: { code: 'refund_exceeds_captured_amount' } });
    });

    it('rejects refunds of payments that were not authorized', async () => {
      const payment = await settledPayment(SCENARIO_TEST_CARDS.decline);

      const response = await refund(payment.id, 100);

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ error: { code: 'invalid_state_transition' } });
    });
  });

  describe('POST /v1/webhooks/acquirer', () => {
    const signedWebhook = (event: object, secret = testConfig().acquirer.webhookSecret) => {
      const body = JSON.stringify(event);
      return gateway.app.inject({
        method: 'POST',
        url: '/v1/webhooks/acquirer',
        payload: body,
        headers: {
          'content-type': 'application/json',
          [WEBHOOK_SIGNATURE_HEADER]: signWebhookPayload(body, secret),
        },
      });
    };

    const approvalFor = (paymentReference: string) => ({
      eventId: 'evt_manual',
      type: 'authorization.approved',
      paymentReference,
      acquirerReference: 'acq_manual',
      occurredAt: '2026-01-15T10:00:00.000Z',
    });

    it('rejects webhooks with an invalid signature', async () => {
      await createPayment(paymentRequestBody(SCENARIO_TEST_CARDS.timeout));

      const response = await signedWebhook(approvalFor('pay_1'), 'whsec_attacker_secret');

      expect(response.statusCode).toBe(401);
      await gateway.simulator.whenIdle();
    });

    it('acknowledges duplicate deliveries without reapplying them', async () => {
      const payment = await settledPayment(SCENARIO_TEST_CARDS.approve);

      const duplicate = await signedWebhook(approvalFor(payment.id));

      expect(duplicate.statusCode).toBe(200);
      expect(duplicate.json()).toEqual({ received: true, result: 'ignored' });
      await expect(balances()).resolves.toEqual({ merchant: 2_500, acquirer: 2_500 });
    });

    it('returns 404 for unknown payments so the acquirer retries', async () => {
      const response = await signedWebhook(approvalFor('pay_unknown'));

      expect(response.statusCode).toBe(404);
    });

    it('rejects malformed payloads', async () => {
      const response = await signedWebhook({ type: 'authorization.approved' });

      expect(response.statusCode).toBe(400);
    });
  });

  it('reports health', async () => {
    const response = await gateway.app.inject({ method: 'GET', url: '/health' });

    expect(response.json()).toEqual({ status: 'ok' });
  });
});
