-- video-analysis: the coach can correct, remove and add events while a match is in review.
--   source     detected (the run found it) | coach_corrected (a coach changed a detected one) |
--              coach_added (a coach added it). A removed event is deleted (the audit line keeps its kind
--              and time, never a name).
--   edited_by  the coach (usr_…) who last changed it; NULL for a detected event nobody touched.
--   edited_at  when.
-- A re-run of the analysis (a retry) replaces every event, edits included: the coach corrects the
-- run they approve.

ALTER TABLE video_events
  ADD COLUMN source text NOT NULL DEFAULT 'detected',
  ADD COLUMN edited_by uuid NULL,
  ADD COLUMN edited_at timestamptz NULL;

-- The default only fills the rows that exist; the column then has none (the entity sets it).
ALTER TABLE video_events ALTER COLUMN source DROP DEFAULT;

ALTER TABLE video_events
  ADD CONSTRAINT video_events_source_check
  CHECK (source IN ('detected', 'coach_corrected', 'coach_added'));
