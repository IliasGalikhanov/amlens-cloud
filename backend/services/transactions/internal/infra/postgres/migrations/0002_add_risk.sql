-- Result of scoring-service: the risk score (NULL when the transaction was
-- refused before scoring) and why it went to an analyst.
ALTER TABLE transactions.transactions
    ADD COLUMN risk_score    integer CHECK (risk_score BETWEEN 0 AND 100),
    ADD COLUMN review_reason text NOT NULL DEFAULT '';
