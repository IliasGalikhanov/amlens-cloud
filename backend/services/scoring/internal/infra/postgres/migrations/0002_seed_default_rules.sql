-- Starting rule set. Administrators change it through the API afterwards;
-- these rows are inserted once, when the schema is created.
--
-- With the default thresholds (review from 40, decline from 80):
--   one large amount               -> 40, review
--   6th transaction in 10 minutes  -> 50, review
--   casino at 3 a.m.               -> 60 + 15 = 75, review
--   large amount in a casino       -> 100, decline
INSERT INTO scoring.rules (id, name, kind, params, score, enabled, created_at, updated_at) VALUES
    ('7a0c1e2b-0001-4000-8000-000000000001', 'Large amount', 'amount_above',
     '{"min_amount": "500000.00", "currency": "KZT"}', 40, true, now(), now()),
    ('7a0c1e2b-0001-4000-8000-000000000002', 'Burst of transactions', 'velocity',
     '{"max_count": 5, "window_minutes": 10}', 50, true, now(), now()),
    ('7a0c1e2b-0001-4000-8000-000000000003', 'Night time', 'night_time',
     '{"from_hour": 0, "to_hour": 6}', 15, true, now(), now()),
    ('7a0c1e2b-0001-4000-8000-000000000004', 'High-risk merchant', 'merchant_keywords',
     '{"keywords": ["casino", "bet", "crypto", "lottery"]}', 60, true, now(), now());
