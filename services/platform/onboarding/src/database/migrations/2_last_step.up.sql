-- Resume on the step left (onboarding map R10 / S16): the step the member last had on screen.
-- Nullable, written by PUT /onboarding/runs/:runId/position; never moves status or the step sets.
-- No new table: journey_runs keeps its RLS ENABLE + FORCE policies from 1_onboarding.up.sql.
ALTER TABLE journey_runs ADD COLUMN last_step text NULL;
