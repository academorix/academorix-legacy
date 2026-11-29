-- scheduling: the smart RSVP reminder (spec 057 V.41) is sent at most once per session.
-- No new table; RLS on events is unchanged.

ALTER TABLE events
  ADD COLUMN auto_reminded_at timestamptz;

-- The cron's cross-academy scan: scheduled, not yet reminded, by start time.
CREATE INDEX events_smart_reminder_idx ON events (starts_at)
  WHERE status = 'scheduled' AND auto_reminded_at IS NULL;
