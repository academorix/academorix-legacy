-- PR 874 final re-review, N1 to N3: a live session that was ever paused for a child-safety report
-- is evidence. Its recording is kept (no job deletes it) and never offered as a public replay;
-- only the safeguarding lead sees it. The lead closing the review starts its deletion window.
ALTER TABLE live_sessions ADD COLUMN review_hold boolean NOT NULL DEFAULT false;
ALTER TABLE live_sessions ADD COLUMN review_closed_at timestamptz NULL;
-- N3: a member's child-safety report the lead dismissed, then raised again: counted, shown to the
-- lead, and it alerts without pausing the stream a second time.
ALTER TABLE reports ADD COLUMN reopened int NOT NULL DEFAULT 0;
