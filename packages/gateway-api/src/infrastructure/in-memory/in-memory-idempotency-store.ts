import type { IdempotencyRecord, IdempotencyStore } from '../../http/idempotency/idempotency-store.js';

const storageKey = (merchantId: string, key: string): string => JSON.stringify([merchantId, key]);

export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<string, IdempotencyRecord>();

  claim(record: IdempotencyRecord): Promise<IdempotencyRecord | null> {
    const id = storageKey(record.merchantId, record.key);
    const existing = this.records.get(id);
    if (existing) {
      return Promise.resolve(existing);
    }
    this.records.set(id, record);
    return Promise.resolve(null);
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
