-- Customers of the mini-bank, each with one KZT account. Money is in tiyn.
-- held_minor is the part of the balance reserved by unsettled payments.
CREATE TABLE bank.customers (
    id              uuid        PRIMARY KEY,
    phone           text        NOT NULL,
    full_name       text        NOT NULL,
    pin_hash        text        NOT NULL,
    failed_attempts integer     NOT NULL DEFAULT 0,
    locked_until    timestamptz,
    account_id      uuid        NOT NULL,
    account_number  text        NOT NULL,
    balance_minor   bigint      NOT NULL,
    held_minor      bigint      NOT NULL DEFAULT 0,
    created_at      timestamptz NOT NULL,
    CONSTRAINT customers_phone_key UNIQUE (phone),
    -- The last line of defence: no bug may create or lose money below zero.
    CONSTRAINT customers_money_check CHECK (held_minor >= 0 AND balance_minor >= held_minor)
);

CREATE TABLE bank.payments (
    id               uuid        PRIMARY KEY,
    kind             text        NOT NULL CHECK (kind IN ('transfer', 'purchase')),
    from_customer_id uuid        NOT NULL REFERENCES bank.customers (id),
    from_account_id  uuid        NOT NULL,
    from_name        text        NOT NULL,
    to_customer_id   uuid        REFERENCES bank.customers (id),
    to_account_id    uuid,
    to_name          text        NOT NULL DEFAULT '',
    merchant_name    text        NOT NULL DEFAULT '',
    amount_minor     bigint      NOT NULL CHECK (amount_minor > 0),
    description      text        NOT NULL DEFAULT '',
    status           text        NOT NULL CHECK (status IN ('processing', 'review', 'completed', 'rejected')),
    reject_code      text        NOT NULL DEFAULT '',
    antifraud_id     uuid,
    idempotency_key  text        NOT NULL,
    created_at       timestamptz NOT NULL,
    updated_at       timestamptz NOT NULL,
    checked_at       timestamptz,
    CONSTRAINT payments_idempotency_key UNIQUE (from_customer_id, idempotency_key),
    CONSTRAINT payments_transfer_check CHECK ((kind = 'transfer') = (to_customer_id IS NOT NULL))
);

CREATE INDEX payments_from_idx ON bank.payments (from_customer_id, created_at DESC, id DESC);
CREATE INDEX payments_to_idx ON bank.payments (to_customer_id, created_at DESC, id DESC);
-- The queue of the settler.
CREATE INDEX payments_unsettled_idx ON bank.payments (checked_at NULLS FIRST) WHERE status IN ('processing', 'review');
