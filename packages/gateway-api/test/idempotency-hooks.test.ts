import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentVersionConflictError } from '../src/application/errors.js';
import { handleError } from '../src/http/error-handler.js';
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENT_REPLAY_HEADER,
  createIdempotencyHooks,
} from '../src/http/idempotency/idempotency-hooks.js';
import type { IdempotencyRecord, IdempotencyStore } from '../src/http/idempotency/idempotency-store.js';
import { InMemoryIdempotencyStore } from '../src/infrastructure/in-memory/in-memory-idempotency-store.js';
import { fixedClock } from './support/fixtures.js';

/** Delays claim results so that concurrent requests all reach the store before any proceeds. */
class SlowClaimStore implements IdempotencyStore {
  constructor(private readonly inner: IdempotencyStore) {}

  async claim(record: IdempotencyRecord): Promise<IdempotencyRecord | null> {
    const existing = await this.inner.claim(record);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return existing;
  }

  save(record: IdempotencyRecord): Promise<void> {
    return this.inner.save(record);
  }

  delete(merchantId: string, key: string): Promise<void> {
    return this.inner.delete(merchantId, key);
  }
}

const buildApp = (store: IdempotencyStore, handler: (body: unknown) => unknown) => {
  const app = Fastify();
  const hooks = createIdempotencyHooks(store, fixedClock);
  app.decorateRequest('merchantId', '');
  app.decorateRequest('idempotency', null);
  app.setErrorHandler(handleError);
  app.post(
    '/things',
    {
      preHandler: [
        (request, _reply, done) => {
          request.merchantId = String(request.headers['x-merchant'] ?? 'merchant_a');
          done();
        },
        hooks.preHandler,
      ],
      onSend: hooks.onSend,
    },
    async (request, reply) => reply.status(201).send(await handler(request.body)),
  );
  return app;
};

const post = (app: FastifyInstance, body: object, headers: Record<string, string> = {}) =>
  app.inject({
    method: 'POST',
    url: '/things',
    payload: body,
    headers: { [IDEMPOTENCY_KEY_HEADER]: 'key_1', ...headers },
  });

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
});

describe('idempotency hooks', () => {
  it('requires a well-formed idempotency key', async () => {
    app = buildApp(new InMemoryIdempotencyStore(), () => ({}));

    const missing = await app.inject({ method: 'POST', url: '/things', payload: {} });
    const malformed = await post(app, {}, { [IDEMPOTENCY_KEY_HEADER]: 'has spaces' });

    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ error: { code: 'idempotency_key_required' } });
    expect(malformed.statusCode).toBe(400);
  });

  it('executes once and replays the stored response for a repeated request', async () => {
    const handler = vi.fn(() => ({ id: 'thing_1' }));
    app = buildApp(new InMemoryIdempotencyStore(), handler);

    const first = await post(app, { name: 'a' });
    const second = await post(app, { name: 'a' });

    expect(handler).toHaveBeenCalledOnce();
    expect(first.statusCode).toBe(201);
    expect(first.headers[IDEMPOTENT_REPLAY_HEADER]).toBeUndefined();
    expect(second.statusCode).toBe(201);
    expect(second.headers[IDEMPOTENT_REPLAY_HEADER]).toBe('true');
    expect(second.body).toBe(first.body);
  });

  it('rejects reuse of a key with a different payload', async () => {
    app = buildApp(new InMemoryIdempotencyStore(), () => ({}));

    await post(app, { name: 'a' });
    const reused = await post(app, { name: 'b' });

    expect(reused.statusCode).toBe(422);
    expect(reused.json()).toMatchObject({ error: { code: 'idempotency_key_reused' } });
  });

  it('scopes keys per merchant', async () => {
    const handler = vi.fn(() => ({}));
    app = buildApp(new InMemoryIdempotencyStore(), handler);

    await post(app, { name: 'a' }, { 'x-merchant': 'merchant_a' });
    await post(app, { name: 'a' }, { 'x-merchant': 'merchant_b' });

    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('reports a conflict while the original request is in progress', async () => {
    const handlerStarted = Promise.withResolvers<undefined>();
    const releaseHandler = Promise.withResolvers<undefined>();
    app = buildApp(new InMemoryIdempotencyStore(), async () => {
      handlerStarted.resolve(undefined);
      await releaseHandler.promise;
      return {};
    });

    const original = post(app, { name: 'a' });
    await handlerStarted.promise;
    const concurrent = await post(app, { name: 'a' });
    releaseHandler.resolve(undefined);
    await original;

    expect(concurrent.statusCode).toBe(409);
    expect(concurrent.json()).toMatchObject({ error: { code: 'request_in_progress' } });
  });

  it('releases the key after a server error so the client can retry', async () => {
    const handler = vi
      .fn<() => unknown>()
      .mockImplementationOnce(() => {
        throw new Error('boom');
      })
      .mockImplementationOnce(() => ({ ok: true }));
    app = buildApp(new InMemoryIdempotencyStore(), handler);

    const failed = await post(app, { name: 'a' });
    const retried = await post(app, { name: 'a' });

    expect(failed.statusCode).toBe(500);
    expect(retried.statusCode).toBe(201);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('releases the key after a concurrent payment modification so the client can retry', async () => {
    const handler = vi
      .fn<() => unknown>()
      .mockImplementationOnce(() => {
        throw new PaymentVersionConflictError('pay_1');
      })
      .mockImplementationOnce(() => ({ ok: true }));
    app = buildApp(new InMemoryIdempotencyStore(), handler);

    const conflicted = await post(app, { name: 'a' });
    const retried = await post(app, { name: 'a' });

    expect(conflicted.statusCode).toBe(409);
    expect(conflicted.json()).toMatchObject({ error: { code: 'payment_modified_concurrently' } });
    expect(retried.statusCode).toBe(201);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('stores client errors so they replay consistently', async () => {
    const handler = vi.fn(() => {
      throw Object.assign(new Error('bad'), { statusCode: 400, code: 'bad_thing' });
    });
    app = buildApp(new InMemoryIdempotencyStore(), handler);

    const first = await post(app, { name: 'a' });
    const second = await post(app, { name: 'a' });

    expect(first.statusCode).toBe(400);
    expect(second.statusCode).toBe(400);
    expect(second.headers[IDEMPOTENT_REPLAY_HEADER]).toBe('true');
    expect(handler).toHaveBeenCalledOnce();
  });

  it('executes exactly once when many first requests with the same key race', async () => {
    const handler = vi.fn(() => ({}));
    const racingApp = buildApp(new SlowClaimStore(new InMemoryIdempotencyStore()), handler);
    app = racingApp;

    const responses = await Promise.all(Array.from({ length: 10 }, () => post(racingApp, { name: 'a' })));

    const statusCodes = responses.map((response) => response.statusCode);
    expect(statusCodes.filter((statusCode) => statusCode === 201)).toHaveLength(1);
    expect(statusCodes.filter((statusCode) => statusCode === 409)).toHaveLength(9);
    expect(handler).toHaveBeenCalledOnce();
  });
});
