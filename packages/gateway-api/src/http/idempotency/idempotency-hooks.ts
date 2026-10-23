import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Clock } from '../../application/ports.js';
import { HttpError } from '../http-error.js';
import type { IdempotencyStore } from './idempotency-store.js';

declare module 'fastify' {
  interface FastifyRequest {
    idempotency: IdempotencyContext | null;
  }
}

export interface IdempotencyContext {
  readonly merchantId: string;
  readonly key: string;
  readonly requestFingerprint: string;
  readonly createdAt: Date;
}

export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
export const IDEMPOTENT_REPLAY_HEADER = 'idempotent-replayed';

const KEY_PATTERN = /^[\w-]{1,255}$/;

const fingerprint = (request: FastifyRequest): string =>
  createHash('sha256')
    .update(`${request.method} ${request.url}\n${JSON.stringify(request.body ?? null)}`)
    .digest('hex');

const readKey = (request: FastifyRequest): string => {
  const key = request.headers[IDEMPOTENCY_KEY_HEADER];
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
    throw new HttpError(
      400,
      'idempotency_key_required',
      `The ${IDEMPOTENCY_KEY_HEADER} header must be 1-255 letters, digits, '_' or '-'`,
    );
  }
  return key;
};

export interface IdempotencyHooks {
  readonly preHandler: (request: FastifyRequest, reply: FastifyReply) => Promise<FastifyReply | undefined>;
  readonly onSend: (request: FastifyRequest, reply: FastifyReply, payload: unknown) => Promise<unknown>;
}

/**
 * Replays the stored response for a repeated (merchant, Idempotency-Key) pair.
 * Must run after authentication, which sets `request.merchantId`.
 *
 * Deliberately naive: the existence check and the claim are separate store calls, so two
 * concurrent first requests with the same key can both pass the check and both execute.
 */
export const createIdempotencyHooks = (store: IdempotencyStore, clock: Clock): IdempotencyHooks => ({
  preHandler: async (request, reply) => {
    const key = readKey(request);
    const context: IdempotencyContext = {
      merchantId: request.merchantId,
      key,
      requestFingerprint: fingerprint(request),
      createdAt: clock.now(),
    };

    const existing = await store.find(context.merchantId, key);
    if (existing) {
      if (existing.requestFingerprint !== context.requestFingerprint) {
        throw new HttpError(
          422,
          'idempotency_key_reused',
          'This idempotency key was already used with a different request',
        );
      }
      if (!existing.response) {
        throw new HttpError(409, 'request_in_progress', 'A request with this idempotency key is in progress');
      }
      return reply
        .status(existing.response.statusCode)
        .header(IDEMPOTENT_REPLAY_HEADER, 'true')
        .type('application/json; charset=utf-8')
        .send(existing.response.body);
    }

    await store.save({ ...context, response: null });
    request.idempotency = context;
    return undefined;
  },

  onSend: async (request, reply, payload) => {
    const context = request.idempotency;
    if (!context) {
      return payload;
    }
    if (reply.statusCode >= 500) {
      await store.delete(context.merchantId, context.key);
      return payload;
    }
    await store.save({
      ...context,
      response: { statusCode: reply.statusCode, body: typeof payload === 'string' ? payload : '' },
    });
    return payload;
  },
});
