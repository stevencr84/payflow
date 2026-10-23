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
  find(merchantId: string, key: string): Promise<IdempotencyRecord | null>;
  /** Inserts or overwrites the record for (merchantId, key). */
  save(record: IdempotencyRecord): Promise<void>;
  delete(merchantId: string, key: string): Promise<void>;
}
