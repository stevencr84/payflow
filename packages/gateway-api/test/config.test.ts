import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/index.js';

const REQUIRED_ENV = {
  API_KEYS: 'sk_a:merchant_a, sk_b:merchant_b',
  ACQUIRER_WEBHOOK_SECRET: 'whsec_0123456789abcdef',
};

describe('loadConfig', () => {
  it('applies defaults and parses API keys', () => {
    expect(loadConfig(REQUIRED_ENV)).toEqual({
      host: '0.0.0.0',
      port: 3000,
      logLevel: 'info',
      storage: { kind: 'sqlite', path: './data/payflow.db' },
      apiKeys: { sk_a: 'merchant_a', sk_b: 'merchant_b' },
      acquirer: {
        id: 'simulator',
        webhookSecret: 'whsec_0123456789abcdef',
        latencyMs: 50,
        webhookDelayMs: 250,
      },
    });
  });

  it('selects in-memory storage', () => {
    expect(loadConfig({ ...REQUIRED_ENV, STORAGE: 'memory' }).storage).toEqual({ kind: 'memory' });
  });

  it.each([
    ['missing API keys', { ACQUIRER_WEBHOOK_SECRET: REQUIRED_ENV.ACQUIRER_WEBHOOK_SECRET }],
    ['malformed API keys', { ...REQUIRED_ENV, API_KEYS: 'no-merchant' }],
    ['a short webhook secret', { ...REQUIRED_ENV, ACQUIRER_WEBHOOK_SECRET: 'short' }],
    ['a non-numeric port', { ...REQUIRED_ENV, PORT: 'eighty' }],
  ])('rejects %s', (_label, env) => {
    expect(() => loadConfig(env)).toThrow();
  });
});
