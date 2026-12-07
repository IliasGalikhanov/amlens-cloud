-- Transfer graph: evaluations remember the kind and, for transfers, the
-- receiving account. Graph rules walk these edges.
ALTER TABLE scoring.evaluations
    ADD COLUMN kind                    text NOT NULL DEFAULT '',
    ADD COLUMN counterparty_account_id uuid;

-- Walking edges backwards (who sent money to this account).
CREATE INDEX evaluations_counterparty_idx ON scoring.evaluations (counterparty_account_id, occurred_at)
    WHERE kind = 'transfer';

ALTER TABLE scoring.rules DROP CONSTRAINT rules_kind_check;
ALTER TABLE scoring.rules ADD CONSTRAINT rules_kind_check CHECK (kind IN (
    'amount_above', 'velocity', 'night_time', 'merchant_keywords', 'transfer_cycle', 'fraud_ring'));

-- With the default thresholds a loop alone sends to review (60); a loop
-- inside a mule ring declines (60 + 50).
INSERT INTO scoring.rules (id, name, kind, params, score, enabled, created_at, updated_at) VALUES
    ('7a0c1e2b-0001-4000-8000-000000000005', 'Money returns to sender', 'transfer_cycle',
     '{"max_length": 4, "window_hours": 168}', 60, true, now(), now()),
    ('7a0c1e2b-0001-4000-8000-000000000006', 'Fraud ring', 'fraud_ring',
     '{"min_members": 4, "min_transfers": 6, "window_hours": 168}', 50, true, now(), now());
