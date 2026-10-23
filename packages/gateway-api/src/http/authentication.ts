import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { HttpError } from './http-error.js';

declare module 'fastify' {
  interface FastifyRequest {
    merchantId: string;
  }
}

const hashApiKey = (apiKey: string): string => createHash('sha256').update(apiKey).digest('hex');

const BEARER_PREFIX = 'Bearer ';

/** Resolves merchants from API keys. Keys are held only as hashes so lookups never compare secrets. */
export class ApiKeyAuthenticator {
  private readonly merchantByKeyHash: ReadonlyMap<string, string>;

  constructor(merchantIdByApiKey: Readonly<Record<string, string>>) {
    this.merchantByKeyHash = new Map(
      Object.entries(merchantIdByApiKey).map(([apiKey, merchantId]) => [hashApiKey(apiKey), merchantId]),
    );
  }

  merchantFor(authorizationHeader: string | undefined): string | null {
    if (!authorizationHeader?.startsWith(BEARER_PREFIX)) {
      return null;
    }
    const apiKey = authorizationHeader.slice(BEARER_PREFIX.length).trim();
    return this.merchantByKeyHash.get(hashApiKey(apiKey)) ?? null;
  }
}

export const authenticateMerchant =
  (authenticator: ApiKeyAuthenticator) =>
  (request: FastifyRequest): Promise<void> => {
    const merchantId = authenticator.merchantFor(request.headers.authorization);
    if (!merchantId) {
      return Promise.reject(new HttpError(401, 'unauthorized', 'A valid API key is required'));
    }
    request.merchantId = merchantId;
    return Promise.resolve();
  };
