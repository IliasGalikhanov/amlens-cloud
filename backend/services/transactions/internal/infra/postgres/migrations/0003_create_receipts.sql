-- Cash receipts that confirm purchases. The file itself lives in the
-- raw-uploads bucket under object_key; this table keeps what OCR read from
-- it and the verdict.
CREATE TABLE transactions.receipts (
    id             uuid        PRIMARY KEY,
    transaction_id uuid        NOT NULL REFERENCES transactions.transactions (id),
    object_key     text        NOT NULL,
    content_type   text        NOT NULL,
    status         text        NOT NULL CHECK (status IN ('awaiting_upload', 'verified', 'mismatch', 'unreadable')),
    total_minor    bigint,
    total_currency char(3),
    issued_at      timestamptz,
    fiscal_sign    text        NOT NULL DEFAULT '',
    seller_bin     text        NOT NULL DEFAULT '',
    merchant_name  text        NOT NULL DEFAULT '',
    mismatches     text[]      NOT NULL DEFAULT '{}',
    created_at     timestamptz NOT NULL,
    updated_at     timestamptz NOT NULL,
    processed_at   timestamptz,
    CONSTRAINT receipts_transaction_key UNIQUE (transaction_id)
);

-- Analyst queue: receipts that did not confirm their purchase.
CREATE INDEX receipts_status_idx ON transactions.receipts (status, updated_at DESC);
