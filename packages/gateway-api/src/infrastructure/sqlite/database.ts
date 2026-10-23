import Database from 'better-sqlite3';

export type SqliteDatabase = Database.Database;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS payments (
    id                    TEXT PRIMARY KEY,
    merchant_id           TEXT NOT NULL,
    amount_minor          INTEGER NOT NULL CHECK (amount_minor > 0),
    currency              TEXT NOT NULL,
    refunded_amount_minor INTEGER NOT NULL CHECK (refunded_amount_minor >= 0),
    status                TEXT NOT NULL,
    status_reason         TEXT,
    acquirer_reference    TEXT,
    card_brand            TEXT NOT NULL,
    card_last4            TEXT NOT NULL,
    card_expiry_month     INTEGER NOT NULL,
    card_expiry_year      INTEGER NOT NULL,
    card_holder_name      TEXT NOT NULL,
    created_at            TEXT NOT NULL,
    updated_at            TEXT NOT NULL,
    version               INTEGER NOT NULL CHECK (version > 0)
  ) STRICT;

  CREATE INDEX IF NOT EXISTS payments_merchant_id ON payments (merchant_id);

  CREATE TABLE IF NOT EXISTS idempotency_keys (
    merchant_id          TEXT NOT NULL,
    idempotency_key      TEXT NOT NULL,
    request_fingerprint  TEXT NOT NULL,
    response_status_code INTEGER,
    response_body        TEXT,
    created_at           TEXT NOT NULL,
    PRIMARY KEY (merchant_id, idempotency_key)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS ledger_transactions (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL,
    payment_id  TEXT NOT NULL,
    occurred_at TEXT NOT NULL
  ) STRICT;

  CREATE INDEX IF NOT EXISTS ledger_transactions_payment_id ON ledger_transactions (payment_id);

  CREATE TABLE IF NOT EXISTS ledger_entries (
    transaction_id TEXT NOT NULL REFERENCES ledger_transactions (id),
    position       INTEGER NOT NULL,
    account_id     TEXT NOT NULL,
    direction      TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
    amount_minor   INTEGER NOT NULL CHECK (amount_minor > 0),
    currency       TEXT NOT NULL,
    PRIMARY KEY (transaction_id, position)
  ) STRICT;

  CREATE INDEX IF NOT EXISTS ledger_entries_account ON ledger_entries (account_id, currency);
`;

/** Opens (or creates) a database and applies the schema. Use ':memory:' for an ephemeral database. */
export const openDatabase = (filename: string): SqliteDatabase => {
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
};
