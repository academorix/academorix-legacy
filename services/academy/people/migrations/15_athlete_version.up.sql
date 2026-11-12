-- people: optimistic-lock version on an athlete's profile fields.
-- `updateAthlete` (name, date of birth, gender, medical note) bumps it; an edit names the version
-- its form loaded and a stale one is refused (`aborted`) instead of putting old values back over
-- a colleague's change. Status changes, the avatar and the clearance mirror do not move it.

ALTER TABLE athletes ADD COLUMN version int NOT NULL DEFAULT 0;
