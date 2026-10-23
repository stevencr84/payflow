import type { IdempotencyRecord, IdempotencyStore } from '../../http/idempotency/idempotency-store.js';

const storageKey = (merchantId: string, key: string): string => JSON.stringify([merchantId, key]);

export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<string, IdempotencyRecord>();

  find(merchantId: string, key: string): Promise<IdempotencyRecord | null> {
    return Promise.resolve(this.records.get(storageKey(merchantId, key)) ?? null);
  }

  save(record: IdempotencyRecord): Promise<void> {
    this.records.set(storageKey(record.merchantId, record.key), record);
    return Promise.resolve();
  }

  delete(merchantId: string, key: string): Promise<void> {
    this.records.delete(storageKey(merchantId, key));
    return Promise.resolve();
  }
}
