import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { InMemoryJournalStore, type JournalStore } from '@payflow/ledger';
import type { PaymentRepository } from '../application/ports.js';
import type { StorageConfig } from '../config.js';
import type { IdempotencyStore } from '../http/idempotency/idempotency-store.js';
import { InMemoryIdempotencyStore } from './in-memory/in-memory-idempotency-store.js';
import { InMemoryPaymentRepository } from './in-memory/in-memory-payment-repository.js';
import { openDatabase } from './sqlite/database.js';
import { SqliteIdempotencyStore } from './sqlite/sqlite-idempotency-store.js';
import { SqliteJournalStore } from './sqlite/sqlite-journal-store.js';
import { SqlitePaymentRepository } from './sqlite/sqlite-payment-repository.js';

export interface Storage {
  readonly payments: PaymentRepository;
  readonly idempotency: IdempotencyStore;
  readonly journal: JournalStore;
  close(): void;
}

const IN_MEMORY_SQLITE = ':memory:';

const createInMemoryStorage = (): Storage => ({
  payments: new InMemoryPaymentRepository(),
  idempotency: new InMemoryIdempotencyStore(),
  journal: new InMemoryJournalStore(),
  close: () => undefined,
});

const createSqliteStorage = (path: string): Storage => {
  if (path !== IN_MEMORY_SQLITE) {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = openDatabase(path);
  return {
    payments: new SqlitePaymentRepository(db),
    idempotency: new SqliteIdempotencyStore(db),
    journal: new SqliteJournalStore(db),
    close: () => db.close(),
  };
};

export const createStorage = (config: StorageConfig): Storage =>
  config.kind === 'memory' ? createInMemoryStorage() : createSqliteStorage(config.path);
