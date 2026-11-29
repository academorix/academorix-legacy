-- Owner decision 2026-11-11 (decisions.md CD-18): a child-safety report pauses a live stream for
-- viewers at once. Only the safeguarding lead (community.oversee) resumes or ends it.
ALTER TABLE live_sessions ADD COLUMN paused_at timestamptz NULL;
