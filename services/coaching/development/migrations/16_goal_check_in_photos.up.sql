-- development: photos on a goal check-in (row 2.33). File ids only (fil_… of platform/files,
-- purpose `goal_photo`, attached to the check-in); never bytes, a URL or a file name. Served as
-- signed URLs per read, and only while the minors photo-consent rule allows it. No new table:
-- RLS on goal_check_ins (ENABLE + FORCE, tenant policy) is unchanged.

ALTER TABLE goal_check_ins
  ADD COLUMN photo_file_ids text[] NOT NULL DEFAULT '{}';
