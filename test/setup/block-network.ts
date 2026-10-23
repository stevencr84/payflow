import net from 'node:net';
import { inspect } from 'node:util';

export class NetworkAccessBlockedError extends Error {
  constructor(target: string) {
    super(`Network access is blocked in tests (attempted: ${target})`);
    this.name = 'NetworkAccessBlockedError';
  }
}

net.Socket.prototype.connect = function blockedConnect(...args: unknown[]): never {
  throw new NetworkAccessBlockedError(inspect(args[0]));
};

globalThis.fetch = (input: string | URL | Request): Promise<Response> =>
  Promise.reject(new NetworkAccessBlockedError(input instanceof Request ? input.url : String(input)));
