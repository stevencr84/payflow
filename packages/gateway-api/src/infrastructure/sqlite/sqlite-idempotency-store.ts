import type { IdempotencyRecord, IdempotencyStore } from '../../http/idempotency/idempotency-store.js';
import type { SqliteDatabase } from './database.js';

interface IdempotencyRow {
  merchant_id: string;
  idempotency_key: string;
  request_fingerprint: string;
  response_status_code: number | null;
  response_body: string | null;
  created_at: string;
}

const toRow = (record: IdempotencyRecord): IdempotencyRow => ({
  merchant_id: record.merchantId,
  idempotency_key: record.key,
  request_fingerprint: record.requestFingerprint,
  response_status_code: record.response?.statusCode ?? null,
  response_body: record.response?.body ?? null,
  created_at: record.createdAt.toISOString(),
});

const fromRow = (row: IdempotencyRow): IdempotencyRecord => ({
  merchantId: row.merchant_id,
  key: row.idempotency_key,
  requestFingerprint: row.request_fingerprint,
  response:
    row.response_status_code === null
      ? null
      : { statusCode: row.response_status_code, body: row.response_body ?? '' },
  createdAt: new Date(row.created_at),
});

export class SqliteIdempotencyStore implements IdempotencyStore {
  private readonly selectOne;
  private readonly upsert;
  private readonly deleteOne;

  constructor(db: SqliteDatabase) {
    this.selectOne = db.prepare<[string, string], IdempotencyRow>(
      'SELECT * FROM idempotency_keys WHERE merchant_id = ? AND idempotency_key = ?',
    );
    this.upsert = db.prepare<[IdempotencyRow]>(`
      INSERT OR REPLACE INTO idempotency_keys (
        merchant_id, idempotency_key, request_fingerprint, response_status_code, response_body, created_at
      ) VALUES (
        @merchant_id, @idempotency_key, @request_fingerprint, @response_status_code, @response_body, @created_at
      )
    `);
    this.deleteOne = db.prepare<[string, string]>(
      'DELETE FROM idempotency_keys WHERE merchant_id = ? AND idempotency_key = ?',
    );
  }

  find(merchantId: string, key: string): Promise<IdempotencyRecord | null> {
    const row = this.selectOne.get(merchantId, key);
    return Promise.resolve(row ? fromRow(row) : null);
  }

  save(record: IdempotencyRecord): Promise<void> {
    this.upsert.run(toRow(record));
    return Promise.resolve();
  }

  delete(merchantId: string, key: string): Promise<void> {
    this.deleteOne.run(merchantId, key);
    return Promise.resolve();
  }
}
