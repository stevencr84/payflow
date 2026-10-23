import { randomUUID } from 'node:crypto';
import { AcquirerSimulator, type WebhookDelivery } from '@payflow/acquirer-simulator';
import { Ledger } from '@payflow/ledger';
import type { FastifyInstance } from 'fastify';
import { ApplyAuthorizationOutcome } from './application/apply-authorization-outcome.js';
import { CreatePayment } from './application/create-payment.js';
import { GetPayment } from './application/get-payment.js';
import { LedgerProjection } from './application/ledger-projection.js';
import { PaymentUnitOfWork } from './application/payment-unit-of-work.js';
import type { Clock, IdGenerator } from './application/ports.js';
import { RefundPayment } from './application/refund-payment.js';
import type { GatewayConfig } from './config.js';
import { buildHttpApp } from './http/app.js';
import { ApiKeyAuthenticator } from './http/authentication.js';
import { createIdempotencyHooks } from './http/idempotency/idempotency-hooks.js';
import { ACQUIRER_WEBHOOK_PATH } from './http/routes/webhook-routes.js';
import { SimulatedAcquirerGateway } from './infrastructure/acquirer/simulated-acquirer-gateway.js';
import { createStorage } from './infrastructure/storage.js';

export interface GatewayOverrides {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
}

export interface Gateway {
  readonly app: FastifyInstance;
  readonly simulator: AcquirerSimulator;
  readonly ledger: Ledger;
  close(): Promise<void>;
}

const systemClock: Clock = { now: () => new Date() };

const randomIds: IdGenerator = (prefix) => `${prefix}_${randomUUID()}`;

/** Composition root: wires storage, domain services, the simulated acquirer and the HTTP app. */
export const createGateway = async (
  config: GatewayConfig,
  overrides: GatewayOverrides = {},
): Promise<Gateway> => {
  const clock = overrides.clock ?? systemClock;
  const ids = overrides.ids ?? randomIds;
  const storage = createStorage(config.storage);
  const ledger = new Ledger(storage.journal);
  const payments = new PaymentUnitOfWork(storage.payments, new LedgerProjection(ledger, config.acquirer.id));

  // The simulator runs in-process and calls back into the app through Fastify's injector, so
  // webhooks traverse the full HTTP pipeline (signature check included) without opening a socket.
  let app: FastifyInstance | null = null;
  const deliverWebhook = async ({ body, headers }: WebhookDelivery): Promise<void> => {
    if (!app) {
      throw new Error('Gateway is not ready to receive webhooks');
    }
    const response = await app.inject({ method: 'POST', url: ACQUIRER_WEBHOOK_PATH, payload: body, headers });
    if (response.statusCode >= 300) {
      throw new Error(`Webhook rejected with status ${String(response.statusCode)}`);
    }
  };
  const simulator = new AcquirerSimulator({
    webhookSecret: config.acquirer.webhookSecret,
    latencyMs: config.acquirer.latencyMs,
    webhookDelayMs: config.acquirer.webhookDelayMs,
    deliverWebhook,
  });
  const acquirer = new SimulatedAcquirerGateway(simulator, config.acquirer.id);

  app = await buildHttpApp(
    {
      createPayment: new CreatePayment(payments, acquirer, clock, ids),
      getPayment: new GetPayment(payments),
      refundPayment: new RefundPayment(payments, clock, ids),
      applyAuthorizationOutcome: new ApplyAuthorizationOutcome(payments, clock),
      authenticator: new ApiKeyAuthenticator(config.apiKeys),
      idempotency: createIdempotencyHooks(storage.idempotency, clock),
      webhookSecret: config.acquirer.webhookSecret,
    },
    { level: config.logLevel },
  );
  const readyApp = app;

  return {
    app: readyApp,
    simulator,
    ledger,
    close: async () => {
      await simulator.whenIdle();
      await readyApp.close();
      storage.close();
    },
  };
};
