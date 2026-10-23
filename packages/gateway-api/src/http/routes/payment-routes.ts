import type { FastifyInstance } from 'fastify';
import type { CreatePayment } from '../../application/create-payment.js';
import type { GetPayment } from '../../application/get-payment.js';
import type { RefundPayment } from '../../application/refund-payment.js';
import type { ApiKeyAuthenticator } from '../authentication.js';
import { authenticateMerchant } from '../authentication.js';
import type { IdempotencyHooks } from '../idempotency/idempotency-hooks.js';
import { presentPayment, presentRefund } from '../presenters.js';
import { createPaymentBody, paymentParams, refundPaymentBody } from '../schemas.js';

export interface PaymentRoutesDeps {
  readonly createPayment: CreatePayment;
  readonly getPayment: GetPayment;
  readonly refundPayment: RefundPayment;
  readonly authenticator: ApiKeyAuthenticator;
  readonly idempotency: IdempotencyHooks;
}

export const registerPaymentRoutes = (app: FastifyInstance, deps: PaymentRoutesDeps): void => {
  const authenticate = authenticateMerchant(deps.authenticator);
  const idempotent = {
    preHandler: [authenticate, deps.idempotency.preHandler],
    onSend: deps.idempotency.onSend,
  };

  app.post('/v1/payments', idempotent, async (request, reply) => {
    const body = createPaymentBody.parse(request.body);
    const result = await deps.createPayment.execute({ merchantId: request.merchantId, ...body });
    if (result.submission !== 'accepted') {
      request.log.warn(
        { paymentId: result.payment.id, submission: result.submission },
        'Acquirer submission did not complete normally',
      );
    }
    return reply
      .status(202)
      .header('location', `/v1/payments/${result.payment.id}`)
      .send(presentPayment(result.payment));
  });

  app.get('/v1/payments/:paymentId', { preHandler: authenticate }, async (request) => {
    const { paymentId } = paymentParams.parse(request.params);
    const payment = await deps.getPayment.execute({ merchantId: request.merchantId, paymentId });
    return presentPayment(payment);
  });

  app.post('/v1/payments/:paymentId/refunds', idempotent, async (request, reply) => {
    const { paymentId } = paymentParams.parse(request.params);
    const { amountMinor } = refundPaymentBody.parse(request.body);
    const result = await deps.refundPayment.execute({
      merchantId: request.merchantId,
      paymentId,
      amountMinor,
    });
    return reply.status(201).send(presentRefund(result));
  });
};
