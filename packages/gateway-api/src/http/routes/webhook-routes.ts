import { WEBHOOK_SIGNATURE_HEADER, verifyWebhookSignature } from '@payflow/acquirer-simulator';
import type { FastifyInstance } from 'fastify';
import type {
  ApplyAuthorizationOutcome,
  AuthorizationOutcome,
} from '../../application/apply-authorization-outcome.js';
import { HttpError } from '../http-error.js';
import { acquirerWebhookBody, type AcquirerWebhookBody } from '../schemas.js';

export const ACQUIRER_WEBHOOK_PATH = '/v1/webhooks/acquirer';

export interface WebhookRoutesDeps {
  readonly applyAuthorizationOutcome: ApplyAuthorizationOutcome;
  readonly webhookSecret: string;
}

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body is not valid JSON');
  }
};

const toOutcome = (event: AcquirerWebhookBody): AuthorizationOutcome =>
  event.type === 'authorization.approved'
    ? { kind: 'approved' }
    : { kind: 'declined', reason: event.declineReason ?? 'unspecified' };

export const registerWebhookRoutes = async (app: FastifyInstance, deps: WebhookRoutesDeps): Promise<void> => {
  // Encapsulated so only this route receives the raw body, which the signature is computed over.
  await app.register((scope, _options, done) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, parsed) => {
      parsed(null, body);
    });

    scope.post(ACQUIRER_WEBHOOK_PATH, async (request) => {
      const rawBody = typeof request.body === 'string' ? request.body : '';
      const signature = request.headers[WEBHOOK_SIGNATURE_HEADER];
      if (typeof signature !== 'string' || !verifyWebhookSignature(rawBody, signature, deps.webhookSecret)) {
        throw new HttpError(401, 'invalid_signature', 'Webhook signature verification failed');
      }
      const event = acquirerWebhookBody.parse(parseJson(rawBody));
      const result = await deps.applyAuthorizationOutcome.execute({
        paymentId: event.paymentReference,
        acquirerReference: event.acquirerReference,
        outcome: toOutcome(event),
      });
      request.log.info(
        { eventId: event.eventId, paymentId: event.paymentReference, result },
        'Webhook processed',
      );
      return { received: true, result };
    });

    done();
  });
};
