import { z } from 'zod';

export type StorageConfig = { readonly kind: 'memory' } | { readonly kind: 'sqlite'; readonly path: string };

export interface GatewayConfig {
  readonly host: string;
  readonly port: number;
  readonly logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  readonly storage: StorageConfig;
  /** API key → merchant id. */
  readonly apiKeys: Readonly<Record<string, string>>;
  readonly acquirer: {
    readonly id: string;
    readonly webhookSecret: string;
    readonly latencyMs: number;
    readonly webhookDelayMs: number;
  };
}

/** Parses "key1:merchant_1,key2:merchant_2". */
const apiKeysSchema = z
  .string()
  .min(1)
  .transform((value, context) => {
    const pairs = value.split(',').map((pair) => pair.trim().split(':'));
    const malformed = pairs.some((pair) => pair.length !== 2 || pair.some((part) => part.length === 0));
    if (malformed) {
      context.addIssue({ code: 'custom', message: 'Expected comma-separated "apiKey:merchantId" pairs' });
      return z.NEVER;
    }
    return Object.fromEntries(pairs) as Record<string, string>;
  });

const milliseconds = z.coerce.number().int().min(0);

const envSchema = z.object({
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(0).max(65_535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  STORAGE: z.enum(['sqlite', 'memory']).default('sqlite'),
  SQLITE_PATH: z.string().min(1).default('./data/payflow.db'),
  API_KEYS: apiKeysSchema,
  ACQUIRER_ID: z.string().min(1).default('simulator'),
  ACQUIRER_WEBHOOK_SECRET: z.string().min(16),
  ACQUIRER_LATENCY_MS: milliseconds.default(50),
  ACQUIRER_WEBHOOK_DELAY_MS: milliseconds.default(250),
});

export const loadConfig = (env: NodeJS.ProcessEnv): GatewayConfig => {
  const parsed = envSchema.parse(env);
  return {
    host: parsed.HOST,
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
    storage: parsed.STORAGE === 'memory' ? { kind: 'memory' } : { kind: 'sqlite', path: parsed.SQLITE_PATH },
    apiKeys: parsed.API_KEYS,
    acquirer: {
      id: parsed.ACQUIRER_ID,
      webhookSecret: parsed.ACQUIRER_WEBHOOK_SECRET,
      latencyMs: parsed.ACQUIRER_LATENCY_MS,
      webhookDelayMs: parsed.ACQUIRER_WEBHOOK_DELAY_MS,
    },
  };
};
