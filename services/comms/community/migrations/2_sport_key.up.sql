-- The team's sport on the item, so lists show its pictogram without asking structure per row.
-- Read from tenancy once, when the post, story or live session is created; null for a branch or
-- academy audience, a team with no sport, and items made before this column existed.
ALTER TABLE posts ADD COLUMN sport_key text NULL;
ALTER TABLE live_sessions ADD COLUMN sport_key text NULL;
