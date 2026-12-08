-- Analytics (rule statistics, replays) read every evaluation of a time
-- window; the account index cannot serve that.
CREATE INDEX evaluations_occurred_idx ON scoring.evaluations (occurred_at);
