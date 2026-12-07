-- Scoring rules: a kind with JSON parameters and a risk weight.
CREATE TABLE scoring.rules (
    id         uuid        PRIMARY KEY,
    name       text        NOT NULL,
    kind       text        NOT NULL CHECK (kind IN ('amount_above', 'velocity', 'night_time', 'merchant_keywords')),
    params     jsonb       NOT NULL,
    score      integer     NOT NULL CHECK (score BETWEEN 1 AND 100),
    enabled    boolean     NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT rules_name_key UNIQUE (name)
);

-- One evaluation per transaction: the decision and why. Also the account
-- history that velocity rules count.
CREATE TABLE scoring.evaluations (
    transaction_id uuid        PRIMARY KEY,
    account_id     uuid        NOT NULL,
    amount_minor   bigint      NOT NULL,
    currency       char(3)     NOT NULL,
    occurred_at    timestamptz NOT NULL,
    score          integer     NOT NULL CHECK (score BETWEEN 0 AND 100),
    decision       text        NOT NULL CHECK (decision IN ('approve', 'review', 'decline')),
    hits           jsonb       NOT NULL,
    created_at     timestamptz NOT NULL
);

CREATE INDEX evaluations_account_occurred_idx ON scoring.evaluations (account_id, occurred_at);
