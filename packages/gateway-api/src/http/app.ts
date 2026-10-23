import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { handleError } from './error-handler.js';
import { registerPaymentRoutes, type PaymentRoutesDeps } from './routes/payment-routes.js';
import { registerWebhookRoutes, type WebhookRoutesDeps } from './routes/webhook-routes.js';

export type HttpAppDeps = PaymentRoutesDeps & WebhookRoutesDeps;

export const buildHttpApp = async (
  deps: HttpAppDeps,
  logger: FastifyServerOptions['logger'] = false,
): Promise<FastifyInstance> => {
  const app = Fastify({ logger });
  app.decorateRequest('merchantId', '');
  app.decorateRequest('idempotency', null);
  app.setErrorHandler(handleError);

  app.get('/health', () => ({ status: 'ok' }));
  registerPaymentRoutes(app, deps);
  await registerWebhookRoutes(app, deps);
  return app;
};
