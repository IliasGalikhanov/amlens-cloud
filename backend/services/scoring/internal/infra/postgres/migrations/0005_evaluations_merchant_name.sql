-- The merchant name lets a replay of past evaluations run merchant_keywords
-- rules. Evaluations stored before this migration keep '' and are reported
-- as incomplete by the replay.
ALTER TABLE scoring.evaluations ADD COLUMN merchant_name text NOT NULL DEFAULT '';
