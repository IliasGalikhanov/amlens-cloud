-- Accounts of bank clients. Money is stored in minor units (tiyn, cents).
CREATE TABLE accounts.accounts (
    id                uuid        PRIMARY KEY,
    number            text        NOT NULL,
    holder_name       text        NOT NULL,
    holder_iin        char(12)    NOT NULL,
    currency          char(3)     NOT NULL CHECK (currency IN ('KZT', 'USD', 'EUR', 'RUB')),
    status            text        NOT NULL CHECK (status IN ('active', 'blocked', 'closed')),
    block_reason      text        NOT NULL DEFAULT '',
    daily_limit_minor bigint      NOT NULL CHECK (daily_limit_minor > 0),
    created_at        timestamptz NOT NULL,
    updated_at        timestamptz NOT NULL,
    CONSTRAINT accounts_number_key UNIQUE (number)
);

-- List newest first, optionally by status.
CREATE INDEX accounts_status_created_idx ON accounts.accounts (status, created_at DESC, id DESC);
CREATE INDEX accounts_created_idx ON accounts.accounts (created_at DESC, id DESC);
-- Find all accounts of one client.
CREATE INDEX accounts_holder_iin_idx ON accounts.accounts (holder_iin);
