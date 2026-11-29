-- Review 2026-11-12, S4: what a post said before an edit is safeguarding evidence for the
-- safeguarding lead only (oversight). Until now only code kept everyone else out; the database
-- now refuses a read too, as safety and medical do for their special-category tables. Writing a
-- version (the author's edit) needs no read and stays as it is; the version goes with its post
-- (ON DELETE CASCADE) or with the academy's erasure, which sets the same transaction setting.
CREATE POLICY post_versions_oversight_only ON post_versions AS RESTRICTIVE FOR SELECT
  USING (current_setting('app.community_oversight', true) = 'on');
