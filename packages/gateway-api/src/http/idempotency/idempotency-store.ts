export interface StoredResponse {
  readonly statusCode: number;
  readonly body: string;
}

export interface IdempotencyRecord {
  readonly merchantId: string;
  readonly key: string;
  readonly requestFingerprint: string;
  /** `null` while the original request is still being processed. */
  readonly response: StoredResponse | null;
  readonly createdAt: Date;
}

export interface IdempotencyStore {
  /**
   * Atomically inserts `record` unless one already exists for (merchantId, key).
   * Returns the existing record when the key is taken, or `null` when this call claimed it.
   */
  claim(record: IdempotencyRecord): Promise<IdempotencyRecord | null>;
  /** Inserts or overwrites the record for (merchantId, key). */
  save(record: IdempotencyRecord): Promise<void>;
  delete(merchantId: string, key: string): Promise<void>;
}
