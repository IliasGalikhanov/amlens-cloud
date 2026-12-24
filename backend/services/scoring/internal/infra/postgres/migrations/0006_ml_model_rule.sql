-- The trained model as a rule kind. Its weights are built into the service
-- (internal/fraudmodel/model.json), the rule only stores the risk limit.
ALTER TABLE scoring.rules DROP CONSTRAINT rules_kind_check;
ALTER TABLE scoring.rules ADD CONSTRAINT rules_kind_check CHECK (kind IN (
    'amount_above', 'velocity', 'night_time', 'merchant_keywords', 'transfer_cycle', 'fraud_ring', 'ml_model'));

-- 40 points: with the default thresholds the model alone sends to review. Its
-- points never lift a score to decline, see domain.Evaluate. 10% is the limit chosen in ml/fraud_model.ipynb.
-- An administrator may already use the name, then the seed is skipped.
INSERT INTO scoring.rules (id, name, kind, params, score, enabled, created_at, updated_at) VALUES
    ('7a0c1e2b-0001-4000-8000-000000000007', 'Fraud model', 'ml_model', '{"min_risk": 10}', 40, true, now(), now())
ON CONFLICT (name) DO NOTHING;
