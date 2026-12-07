-- Payments, transfers and withdrawals with their anti-fraud decision.
-- account_id points into accounts-service; there is no foreign key across
-- services, the reference is checked over REST when the row is written.
CREATE TABLE transactions.transactions (
    id                      uuid        PRIMARY KEY,
    account_id              uuid        NOT NULL,
    kind                    text        NOT NULL CHECK (kind IN ('purchase', 'transfer', 'withdrawal')),
    amount_minor            bigint      NOT NULL CHECK (amount_minor > 0),
    currency                char(3)     NOT NULL CHECK (currency IN ('KZT', 'USD', 'EUR', 'RUB')),
    merchant_name           text        NOT NULL DEFAULT '',
    counterparty_account_id uuid,
    description             text        NOT NULL DEFAULT '',
    status                  text        NOT NULL CHECK (status IN ('pending', 'review', 'approved', 'declined')),
    decline_reason          text        NOT NULL DEFAULT '',
    decided_by              text        NOT NULL DEFAULT '',
    idempotency_key         text,
    created_at              timestamptz NOT NULL,
    updated_at              timestamptz NOT NULL,
    CONSTRAINT transactions_idempotency_key UNIQUE (account_id, idempotency_key)
);

-- Account history and the daily-limit sum.
CREATE INDEX transactions_account_created_idx ON transactions.transactions (account_id, created_at DESC, id DESC);
-- Analyst queue: everything waiting for review, newest first.
CREATE INDEX transactions_status_created_idx ON transactions.transactions (status, created_at DESC, id DESC);
CREATE INDEX transactions_created_idx ON transactions.transactions (created_at DESC, id DESC);
