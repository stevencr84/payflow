import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AcquirerBadGatewayError,
  AcquirerSimulator,
  AcquirerTimeoutError,
  SCENARIO_TEST_CARDS,
  WEBHOOK_SIGNATURE_HEADER,
  verifyWebhookSignature,
  type AcquirerSimulatorOptions,
  type AuthorizationRequest,
  type AuthorizationWebhookEvent,
  type WebhookDelivery,
} from '../src/index.js';

const SECRET = 'whsec_test';

const requestFor = (cardNumber: string): AuthorizationRequest => ({
  paymentReference: 'pay_1',
  amountMinor: 1_000,
  currency: 'GBP',
  card: { number: cardNumber, expiryMonth: 12, expiryYear: 2030, cvc: '123', holderName: 'Ada' },
});

const createSimulator = (overrides: Partial<AcquirerSimulatorOptions> = {}) => {
  const deliveries: WebhookDelivery[] = [];
  let sequence = 0;
  const simulator = new AcquirerSimulator({
    webhookSecret: SECRET,
    deliverWebhook: (delivery) => {
      deliveries.push(delivery);
      return Promise.resolve();
    },
    generateId: () => String(++sequence),
    now: () => new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  });
  const events = (): AuthorizationWebhookEvent[] =>
    deliveries.map((delivery) => JSON.parse(delivery.body) as AuthorizationWebhookEvent);
  return { simulator, deliveries, events };
};

afterEach(() => {
  vi.useRealTimers();
});

describe('AcquirerSimulator', () => {
  it('acknowledges approvals and delivers the outcome by webhook', async () => {
    const { simulator, events } = createSimulator();

    const ack = await simulator.authorize(requestFor(SCENARIO_TEST_CARDS.approve));

    expect(ack).toEqual({ acquirerReference: 'acq_1', status: 'pending' });
    expect(events()).toEqual([]);

    await simulator.whenIdle();

    expect(events()).toEqual([
      {
        eventId: 'evt_2',
        type: 'authorization.approved',
        paymentReference: 'pay_1',
        acquirerReference: 'acq_1',
        occurredAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });

  it('delivers declines with a reason', async () => {
    const { simulator, events } = createSimulator();

    await simulator.authorize(requestFor(SCENARIO_TEST_CARDS.decline));
    await simulator.whenIdle();

    expect(events()).toEqual([
      expect.objectContaining({ type: 'authorization.declined', declineReason: 'card_declined' }),
    ]);
  });

  it('times out synchronously but still approves by webhook', async () => {
    const { simulator, events } = createSimulator();

    await expect(simulator.authorize(requestFor(SCENARIO_TEST_CARDS.timeout))).rejects.toBeInstanceOf(
      AcquirerTimeoutError,
    );
    await simulator.whenIdle();

    expect(events()).toEqual([expect.objectContaining({ type: 'authorization.approved' })]);
  });

  it('returns a 502 and never sends a webhook', async () => {
    const { simulator, events } = createSimulator();

    await expect(simulator.authorize(requestFor(SCENARIO_TEST_CARDS.bad_gateway))).rejects.toMatchObject({
      statusCode: 502,
      name: AcquirerBadGatewayError.name,
    });
    await simulator.whenIdle();

    expect(events()).toEqual([]);
  });

  it('signs every webhook with the shared secret', async () => {
    const { simulator, deliveries } = createSimulator();

    await simulator.authorize(requestFor(SCENARIO_TEST_CARDS.approve));
    await simulator.whenIdle();

    const [delivery] = deliveries;
    const signature = delivery?.headers[WEBHOOK_SIGNATURE_HEADER] ?? '';
    expect(verifyWebhookSignature(delivery?.body ?? '', signature, SECRET)).toBe(true);
    expect(verifyWebhookSignature(delivery?.body ?? '', signature, 'wrong-secret')).toBe(false);
    expect(verifyWebhookSignature(`${delivery?.body ?? ''} `, signature, SECRET)).toBe(false);
  });

  it('retries failed deliveries and records the final failure', async () => {
    const deliverWebhook = vi
      .fn<(delivery: WebhookDelivery) => Promise<void>>()
      .mockRejectedValueOnce(new Error('503'))
      .mockResolvedValueOnce(undefined);
    const { simulator } = createSimulator({ deliverWebhook });

    await simulator.authorize(requestFor(SCENARIO_TEST_CARDS.approve));
    await simulator.whenIdle();

    expect(deliverWebhook).toHaveBeenCalledTimes(2);
    expect(simulator.failedDeliveries).toEqual([]);

    deliverWebhook.mockRejectedValue(new Error('down'));
    await simulator.authorize(requestFor(SCENARIO_TEST_CARDS.approve));
    await simulator.whenIdle();

    expect(deliverWebhook).toHaveBeenCalledTimes(5);
    expect(simulator.failedDeliveries).toEqual([expect.objectContaining({ error: new Error('down') })]);
  });

  it('applies the configured latency and webhook delay', async () => {
    vi.useFakeTimers();
    const { simulator, events } = createSimulator({ latencyMs: 200, webhookDelayMs: 1_000 });

    const settled = vi.fn();
    void simulator.authorize(requestFor(SCENARIO_TEST_CARDS.approve)).then(settled);

    await vi.advanceTimersByTimeAsync(199);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(999);
    expect(events()).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(events()).toHaveLength(1);
  });

  it('accepts a custom scenario resolver', async () => {
    const { simulator } = createSimulator({ resolveScenario: () => 'bad_gateway' });

    await expect(simulator.authorize(requestFor(SCENARIO_TEST_CARDS.approve))).rejects.toBeInstanceOf(
      AcquirerBadGatewayError,
    );
  });
});
