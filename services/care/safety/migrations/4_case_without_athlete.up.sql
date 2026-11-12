-- A safeguarding case can be about an item with no named child: a child-safety report in the
-- academy community on a post with no tagged athlete, or on a live stream (spec 055; review
-- 2026-11-12, M1). Such a report must still open a case, so the athlete is optional.
ALTER TABLE safeguarding_cases ALTER COLUMN athlete_id DROP NOT NULL;
