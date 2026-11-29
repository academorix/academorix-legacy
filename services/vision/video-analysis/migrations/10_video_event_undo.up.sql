-- video-analysis: removing an event can be undone (board VideoEvents), and a coach-added event may have
-- no spot on the pitch.
--   removed_at / removed_by  a removed event stays 30 days, hidden from every read and count, so the coach
--                            can bring it back (video-raw-retention deletes it for good after 30 days).
--   x_m / y_m                may be NULL: an event the coach adds without clicking the plan counts but has
--                            no spot on the heat map.
ALTER TABLE video_events
  ADD COLUMN removed_at timestamptz NULL,
  ADD COLUMN removed_by uuid NULL;

ALTER TABLE video_events
  ALTER COLUMN x_m DROP NOT NULL,
  ALTER COLUMN y_m DROP NOT NULL;

CREATE INDEX video_events_removed_idx ON video_events (match_id) WHERE removed_at IS NOT NULL;
