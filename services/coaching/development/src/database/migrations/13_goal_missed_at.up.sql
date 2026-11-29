-- development: the date a goal was missed (row 2.20, ANALYTICS.md `dev.goals_missed`). `achieved_at`
-- already exists; with `missed_at` the dashboards compare achieved / missed goals with the 30 days
-- before. Set when the daily sweep marks a goal missed; cleared when staff extend it again.
-- Goals already missed take the day they were last updated (the sweep's day).
--
-- RLS: goals keeps ENABLE + FORCE and its tenant policies; one column.
ALTER TABLE goals ADD COLUMN missed_at timestamptz NULL;
UPDATE goals SET missed_at = updated_at WHERE status = 'missed' AND missed_at IS NULL;
