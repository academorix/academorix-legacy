-- development: progress nudges and fortnightly goal check-in prompts (spec 057 V.44 / A1, A4).
-- Sent by the daily goals job, once per window; no new table, RLS on goals unchanged.

ALTER TABLE goals
  ADD COLUMN check_in_prompted_on text NULL,              -- YYYY-MM-DD of the last prompt
  ADD COLUMN nearly_sent boolean NOT NULL DEFAULT false;  -- the one "nearly there" nudge
