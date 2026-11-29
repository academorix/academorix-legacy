-- Safeguarding retention (docs/policies/tenant-erasure.md): a sealed case is kept until the child
-- turns 25 or retention.safeguarding.yearsAfterClose (7 minimum) after the case closes, whichever
-- is later. Tenant erasure deletes the `athletes` read model, so the child's date of birth is
-- copied onto the sealed case first (erasure.ts, special category: stays behind the DSL-only
-- restrictive policy with the rest of the row) and the daily retention sweep (retention.ts)
-- reads it. Null = unknown (the athlete row was already gone); the sweep then counts from the
-- close date alone.
ALTER TABLE safeguarding_cases ADD COLUMN athlete_date_of_birth text NULL;  -- YYYY-MM-DD
