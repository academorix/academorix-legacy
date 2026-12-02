-- tenancy: structure_staff.profile->>'userId' is a public user id or absent (ACA-3001, CTO 1 Dec).
--
-- The value feeds iam's team_coach_sync (coach grants), so it sits on an authorization path. Both
-- writers check it today (saveStaff: fromPublicId("user"); the console self-add: the session's own
-- user id). This CHECK makes the database hold it too: absent / JSON null, or `usr_` + 26 Crockford
-- base32 characters (the first 0-7, so the body fits 128 bits), exactly what fromPublicId("user")
-- accepts.
--
-- NOT VALID: new and updated rows are checked from now on; existing rows are not re-read during the
-- deploy. `ALTER TABLE structure_staff VALIDATE CONSTRAINT structure_staff_user_id_public` can follow
-- once a read-only count on each environment is zero.
--
-- RLS: structure_staff keeps ENABLE + FORCE and its tenant policy; one check, no data change.
ALTER TABLE structure_staff
  ADD CONSTRAINT structure_staff_user_id_public CHECK (
    profile->>'userId' IS NULL
    OR profile->>'userId' ~ '^usr_[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25}$'
  ) NOT VALID;
