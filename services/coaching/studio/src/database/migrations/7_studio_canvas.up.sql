-- studio: the approved Coach Studio canvas (ACA-1463). Formations are archived, never deleted
-- (a lineup that uses one keeps rendering it); a drill names who changed it last ("edited by");
-- a board says where it came from (a board opened from a match video moment is never shared with
-- athletes). Existing rows: formations stay live, drills have no editor yet, boards are "studio".

ALTER TABLE studio_formations ADD COLUMN archived_at timestamptz NULL;

ALTER TABLE drills ADD COLUMN updated_by text NULL;        -- usr_… (as owner_user_id); null before
ALTER TABLE drills ADD COLUMN updated_by_name text NULL;   -- the editor's display name then

ALTER TABLE studio_boards ADD COLUMN origin text NOT NULL DEFAULT 'studio';  -- studio | video
